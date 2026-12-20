<?php

declare(strict_types=1);

namespace App\Tests\Api;

use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;

final class PagesApiTest extends WebTestCase
{
    public function testGetPagesCollection(): void
    {
        $client = static::createClient();
        $client->request('GET', '/api/pages', [], [], [
            'HTTP_ACCEPT' => 'application/ld+json',
        ]);

        self::assertResponseIsSuccessful();

        $contentType = (string) $client->getResponse()->headers->get('content-type');
        self::assertStringStartsWith('application/ld+json', $contentType);
    }

    public function testCreatePageAndNestedBlocks(): void
    {
        $client = static::createClient();
        $slug = 'montmartre-' . uniqid('', false);

        // 1. Create Page
        $client->request('POST', '/api/pages', [], [], [
            'CONTENT_TYPE' => 'application/ld+json',
            'HTTP_ACCEPT' => 'application/ld+json',
        ], json_encode([
            'title' => 'Montmartre',
            'slug' => $slug,
        ], JSON_THROW_ON_ERROR));

        self::assertResponseStatusCodeSame(201);
        $pageData = json_decode((string) $client->getResponse()->getContent(), true, 512, JSON_THROW_ON_ERROR);
        $pageIri = $pageData['@id'];

        // 2. Create parent Block (heading)
        $client->request('POST', '/api/blocks', [], [], [
            'CONTENT_TYPE' => 'application/ld+json',
            'HTTP_ACCEPT' => 'application/ld+json',
        ], json_encode([
            'page' => $pageIri,
            'type' => 'heading',
            'content' => 'Histoire de la butte',
            'position' => 0,
            'metadata' => ['epoch' => 'haussmann'],
        ], JSON_THROW_ON_ERROR));

        self::assertResponseStatusCodeSame(201);
        $parentBlockData = json_decode((string) $client->getResponse()->getContent(), true, 512, JSON_THROW_ON_ERROR);
        $parentIri = $parentBlockData['@id'];

        // 3. Create child Block (callout / film data)
        $client->request('POST', '/api/blocks', [], [], [
            'CONTENT_TYPE' => 'application/ld+json',
            'HTTP_ACCEPT' => 'application/ld+json',
        ], json_encode([
            'page' => $pageIri,
            'parent' => $parentIri,
            'type' => 'callout',
            'content' => 'Le Fabuleux Destin d\'Amélie Poulain',
            'position' => 0,
            'metadata' => ['director' => 'Jean-Pierre Jeunet', 'year' => 2001, 'source' => 'Wikidata'],
        ], JSON_THROW_ON_ERROR));

        self::assertResponseStatusCodeSame(201);
        $childData = json_decode((string) $client->getResponse()->getContent(), true, 512, JSON_THROW_ON_ERROR);
        self::assertIsArray($childData['parent']);
        self::assertSame($parentIri, $childData['parent']['@id']);
    }
}