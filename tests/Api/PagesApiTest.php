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

    public function testPreventParentCycleOnPatch(): void
    {
        $client = static::createClient();
        $slug = 'cycle-test-' . uniqid('', false);

        // 1. Créer une page
        $client->request('POST', '/api/pages', [], [], [
            'CONTENT_TYPE' => 'application/ld+json',
            'HTTP_ACCEPT' => 'application/ld+json',
        ], json_encode([
            'title' => 'Cycle Test',
            'slug' => $slug,
        ], JSON_THROW_ON_ERROR));

        self::assertResponseStatusCodeSame(201);
        $pageIri = json_decode((string) $client->getResponse()->getContent(), true, 512, JSON_THROW_ON_ERROR)['@id'];

        // 2. Créer un bloc parent
        $client->request('POST', '/api/blocks', [], [], [
            'CONTENT_TYPE' => 'application/ld+json',
            'HTTP_ACCEPT' => 'application/ld+json',
        ], json_encode([
            'page' => $pageIri,
            'type' => 'heading',
            'content' => 'Parent',
            'position' => 0,
        ], JSON_THROW_ON_ERROR));

        self::assertResponseStatusCodeSame(201);
        $parentIri = json_decode((string) $client->getResponse()->getContent(), true, 512, JSON_THROW_ON_ERROR)['@id'];

        // 3. Créer un bloc enfant
        $client->request('POST', '/api/blocks', [], [], [
            'CONTENT_TYPE' => 'application/ld+json',
            'HTTP_ACCEPT' => 'application/ld+json',
        ], json_encode([
            'page' => $pageIri,
            'parent' => $parentIri,
            'type' => 'paragraph',
            'content' => 'Child',
            'position' => 0,
        ], JSON_THROW_ON_ERROR));

        self::assertResponseStatusCodeSame(201);
        $childIri = json_decode((string) $client->getResponse()->getContent(), true, 512, JSON_THROW_ON_ERROR)['@id'];

        // 4. Tenter de définir l'enfant comme parent du parent => doit renvoyer 422
        $client->request('PATCH', $parentIri, [], [], [
            'CONTENT_TYPE' => 'application/merge-patch+json',
            'HTTP_ACCEPT' => 'application/ld+json',
        ], json_encode([
            'parent' => $childIri,
        ], JSON_THROW_ON_ERROR));

        self::assertResponseStatusCodeSame(422);
    }


    public function testFilterPagesByExactSlug(): void
    {
        $client = static::createClient();
        $slug = 'pont-neuf-' . uniqid('', false);

        // 1. Créer une page avec un slug précis
        $client->request('POST', '/api/pages', [], [], [
            'CONTENT_TYPE' => 'application/ld+json',
            'HTTP_ACCEPT' => 'application/ld+json',
        ], json_encode([
            'title' => 'Pont-Neuf',
            'slug' => $slug,
        ], JSON_THROW_ON_ERROR));

        self::assertResponseStatusCodeSame(201);

        // 2. Filtrage exact : doit retourner la page
        $client->request('GET', '/api/pages', ['slug' => $slug], [], [
            'HTTP_ACCEPT' => 'application/ld+json',
        ]);

        self::assertResponseIsSuccessful();
        $found = json_decode((string) $client->getResponse()->getContent(), true, 512, JSON_THROW_ON_ERROR);
        $members = $found['member'] ?? $found['hydra:member'] ?? [];
        self::assertCount(1, $members);
        self::assertSame($slug, $members[0]['slug']);

        // 3. Filtrage sur un slug inexistant : collection vide
        $client->request('GET', '/api/pages', ['slug' => 'slug-inexistant-xyz'], [], [
            'HTTP_ACCEPT' => 'application/ld+json',
        ]);

        self::assertResponseIsSuccessful();
        $empty = json_decode((string) $client->getResponse()->getContent(), true, 512, JSON_THROW_ON_ERROR);
        $emptyMembers = $empty['member'] ?? $empty['hydra:member'] ?? [];
        self::assertSame([], $emptyMembers);
    }

    public function testFilterBlocksByPageAndType(): void
    {
        $client = static::createClient();
        $slug = 'blocks-filter-' . uniqid('', false);

        // 1. Créer une page
        $client->request('POST', '/api/pages', [], [], [
            'CONTENT_TYPE' => 'application/ld+json',
            'HTTP_ACCEPT' => 'application/ld+json',
        ], json_encode([
            'title' => 'Louvre',
            'slug' => $slug,
        ], JSON_THROW_ON_ERROR));

        self::assertResponseStatusCodeSame(201);
        $pageData = json_decode((string) $client->getResponse()->getContent(), true, 512, JSON_THROW_ON_ERROR);
        $pageId = (int) $pageData['id'];
        $pageIri = (string) $pageData['@id'];

        // 2. Créer un bloc paragraph (à exclure par le filtre type=callout)
        $client->request('POST', '/api/blocks', [], [], [
            'CONTENT_TYPE' => 'application/ld+json',
            'HTTP_ACCEPT' => 'application/ld+json',
        ], json_encode([
            'page' => $pageIri,
            'type' => 'paragraph',
            'content' => 'Note historique générale.',
            'position' => 0,
        ], JSON_THROW_ON_ERROR));

        self::assertResponseStatusCodeSame(201);

        // 3. Créer un bloc callout (à inclure par le filtre)
        $client->request('POST', '/api/blocks', [], [], [
            'CONTENT_TYPE' => 'application/ld+json',
            'HTTP_ACCEPT' => 'application/ld+json',
        ], json_encode([
            'page' => $pageIri,
            'type' => 'callout',
            'content' => 'Bande à part (1964)',
            'position' => 1,
            'metadata' => ['director' => 'Jean-Luc Godard', 'year' => 1964],
        ], JSON_THROW_ON_ERROR));

        self::assertResponseStatusCodeSame(201);

        // 4. Vérifier GET /api/blocks?page.id={id}&type=callout
        $uri = '/api/blocks?page.id=' . $pageId . '&type=callout';
        $client->request('GET', $uri, [], [], [
            'HTTP_ACCEPT' => 'application/ld+json',
        ]);

        self::assertResponseIsSuccessful();
        $payload = json_decode((string) $client->getResponse()->getContent(), true, 512, JSON_THROW_ON_ERROR);
        $members = $payload['member'] ?? $payload['hydra:member'] ?? [];

        self::assertCount(1, $members);
        self::assertSame('callout', $members[0]['type']);
        self::assertSame('Bande à part (1964)', $members[0]['content']);
    }


    public function testDeletePageCascadesToBlocks(): void
    {
        $client = static::createClient();
        $slug = 'cascade-delete-' . uniqid('', false);

        // 1. Créer une page
        $client->request('POST', '/api/pages', [], [], [
            'CONTENT_TYPE' => 'application/ld+json',
            'HTTP_ACCEPT' => 'application/ld+json',
        ], json_encode([
            'title' => 'Page à supprimer',
            'slug' => $slug,
        ], JSON_THROW_ON_ERROR));

        self::assertResponseStatusCodeSame(201);
        $pageData = json_decode((string) $client->getResponse()->getContent(), true, 512, JSON_THROW_ON_ERROR);
        $pageId = (int) $pageData['id'];
        $pageIri = (string) $pageData['@id'];

        // 2. Créer un bloc rattaché à cette page
        $client->request('POST', '/api/blocks', [], [], [
            'CONTENT_TYPE' => 'application/ld+json',
            'HTTP_ACCEPT' => 'application/ld+json',
        ], json_encode([
            'page' => $pageIri,
            'type' => 'paragraph',
            'content' => 'Bloc qui doit disparaître avec la page.',
            'position' => 0,
        ], JSON_THROW_ON_ERROR));

        self::assertResponseStatusCodeSame(201);
        $blockIri = (string) json_decode((string) $client->getResponse()->getContent(), true, 512, JSON_THROW_ON_ERROR)['@id'];

        // 3. Supprimer la page
        $client->request('DELETE', $pageIri, [], [], [
            'HTTP_ACCEPT' => 'application/ld+json',
        ]);

        self::assertResponseStatusCodeSame(204);

        // 4. Vérifier que la page et le bloc renvoient bien 404
        $client->request('GET', $pageIri, [], [], [
            'HTTP_ACCEPT' => 'application/ld+json',
        ]);
        self::assertResponseStatusCodeSame(404);

        $client->request('GET', $blockIri, [], [], [
            'HTTP_ACCEPT' => 'application/ld+json',
        ]);
        self::assertResponseStatusCodeSame(404);

        // 5. Vérifier que la collection filtrée par page.id est vide
        $client->request('GET', '/api/blocks?page.id=' . $pageId, [], [], [
            'HTTP_ACCEPT' => 'application/ld+json',
        ]);
        self::assertResponseIsSuccessful();
        $payload = json_decode((string) $client->getResponse()->getContent(), true, 512, JSON_THROW_ON_ERROR);
        $members = $payload['member'] ?? $payload['hydra:member'] ?? [];
        self::assertSame([], $members);
    }


}