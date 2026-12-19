<?php

declare(strict_types=1);

namespace App\Tests\Api;

use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;

final class PagesApiTest extends WebTestCase
{
    public function testGetPagesCollection(): void
    {
        $client = static::createClient();
        $client->request('GET', '/api/pages', [
            'HTTP_ACCEPT' => 'application/ld+json',
        ]);

        self::assertResponseIsSuccessful();

        $contentType = (string) $client->getResponse()->headers->get('content-type');
        self::assertStringStartsWith('application/ld+json', $contentType);
    }
}