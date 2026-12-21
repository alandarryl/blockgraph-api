<?php

declare(strict_types=1);

namespace App\Tests\Api;

use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;

final class AuthApiTest extends WebTestCase
{
    private KernelBrowser $client;
    private string $email;

    protected function setUp(): void
    {
        $this->client = static::createClient();
        $this->email = 'test-'.bin2hex(random_bytes(4)).'@example.com';
    }

    protected function tearDown(): void
    {
        // Nettoyage : le compte créé par le test ne doit pas rester en base.
        $em = static::getContainer()->get('doctrine')->getManager();
        $em->getConnection()->executeStatement('DELETE FROM users WHERE email = ?', [$this->email]);
        parent::tearDown();
    }

    /** @param array<string, mixed>|null $body */
    private function call(string $method, string $uri, ?array $body = null, ?string $token = null, string $type = 'application/json'): array
    {
        $server = ['CONTENT_TYPE' => $type, 'HTTP_ACCEPT' => 'application/ld+json'];
        if ($token) {
            $server['HTTP_AUTHORIZATION'] = 'Bearer '.$token;
        }
        $this->client->request($method, $uri, server: $server, content: $body === null ? null : json_encode($body, JSON_THROW_ON_ERROR));

        $raw = $this->client->getResponse()->getContent();

        return $raw ? (json_decode($raw, true) ?? []) : [];
    }

    private function register(string $password = 'un-bon-mot-de-passe'): string
    {
        $data = $this->call('POST', '/api/register', ['email' => $this->email, 'password' => $password]);
        self::assertResponseStatusCodeSame(201);

        return $data['token'];
    }

    public function testAnonymousCanRead(): void
    {
        $this->call('GET', '/api/pages');
        self::assertResponseIsSuccessful();
        $this->call('GET', '/api/blocks');
        self::assertResponseIsSuccessful();
    }

    public function testAnonymousCannotWrite(): void
    {
        $this->call('POST', '/api/pages', ['title' => 'Interdit', 'slug' => 'interdit-'.bin2hex(random_bytes(3))], type: 'application/ld+json');
        self::assertResponseStatusCodeSame(401);
    }

    public function testRegisterThenWrite(): void
    {
        $token = $this->register();
        $slug = 'test-'.bin2hex(random_bytes(4));

        $page = $this->call('POST', '/api/pages', ['title' => 'Page de test', 'slug' => $slug], $token, 'application/ld+json');
        self::assertResponseStatusCodeSame(201);

        $this->call('DELETE', $page['@id'], null, $token);
        self::assertResponseStatusCodeSame(204);
    }

    public function testLoginReturnsToken(): void
    {
        $this->register();
        $data = $this->call('POST', '/api/login_check', ['email' => $this->email, 'password' => 'un-bon-mot-de-passe']);
        self::assertResponseIsSuccessful();
        self::assertArrayHasKey('token', $data);
    }

    public function testWrongPasswordIsRefused(): void
    {
        $this->register();
        $this->call('POST', '/api/login_check', ['email' => $this->email, 'password' => 'mauvais-mot-de-passe']);
        self::assertResponseStatusCodeSame(401);
    }

    public function testShortPasswordIsRejected(): void
    {
        $data = $this->call('POST', '/api/register', ['email' => $this->email, 'password' => 'court']);
        self::assertResponseStatusCodeSame(422);
        self::assertSame('password', $data['violations'][0]['propertyPath']);
    }

    public function testDuplicateEmailIsRejected(): void
    {
        $this->register();
        $data = $this->call('POST', '/api/register', ['email' => $this->email, 'password' => 'un-bon-mot-de-passe']);
        self::assertResponseStatusCodeSame(422);
        self::assertSame('email', $data['violations'][0]['propertyPath']);
    }

    public function testMeNeedsAToken(): void
    {
        $this->call('GET', '/api/me');
        self::assertResponseStatusCodeSame(401);

        $me = $this->call('GET', '/api/me', null, $this->register());
        self::assertResponseIsSuccessful();
        self::assertSame($this->email, $me['email']);
    }

    public function testInvalidTokenIsRefusedEvenOnARead(): void
    {
        $this->call('GET', '/api/pages', null, 'pas.un.jeton');
        self::assertResponseStatusCodeSame(401);
    }
}
