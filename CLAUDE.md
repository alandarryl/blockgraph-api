# CLAUDE.md — BlockGraph API (Frontend Integration)

## Contexte
Application de gestion de pages et de blocs hiérarchiques (arbre parent/enfant) destinée au portfolio PHP 8.4 et à une future intégration dans **ChronoMap Paris**.

- **Backend** : Symfony 8.2, API Platform 5.1, Doctrine ORM, MariaDB (`blockgraph_db`)
- **Base URL (dev)** : `http://localhost/blockgraph-api/public` (ou `http://127.0.0.1:8000` avec `symfony server:start`)
- **Préfixe API** : `/api`
- **Format** : JSON-LD / Hydra (`application/ld+json`)

## En-têtes HTTP & CORS
- `GET` / `DELETE` : `Accept: application/ld+json`
- `POST` : `Content-Type: application/ld+json` + `Accept: application/ld+json`
- `PATCH` : `Content-Type: application/merge-patch+json` + `Accept: application/ld+json`
- Collections API Platform 5 : lire **`member`** (fallback `hydra:member`) et **`totalItems`**.
- CORS configuré sur `^/api` (`Content-Type`, `Authorization`, `Accept`, expose `Link`).

## Endpoints
| Ressource | Méthode | URL | Usage |
|---|---|---|---|
| Pages | `GET` | `/api/pages` | Liste paginée |
| Pages | `GET` | `/api/pages?slug={slug}` | Recherche exacte par slug |
| Pages | `GET` | `/api/pages/{id}` | Détail page + blocs |
| Pages | `POST` | `/api/pages` | Créer une page (`201`) |
| Pages | `PATCH` | `/api/pages/{id}` | Modifier une page (`200`) |
| Pages | `DELETE` | `/api/pages/{id}` | Supprimer en cascade page + blocs (`204`) |
| Blocs | `GET` | `/api/blocks` | Liste paginée |
| Blocs | `GET` | `/api/blocks?page.id={id}` | Blocs d'une page |
| Blocs | `GET` | `/api/blocks?page.id={id}&type={type}` | Filtre combiné page + type |
| Blocs | `GET` | `/api/blocks/{id}` | Détail d'un bloc |
| Blocs | `POST` | `/api/blocks` | Créer un bloc (`201`) |
| Blocs | `PATCH` | `/api/blocks/{id}` | Modifier contenu/position/metadata/parent (`200`) |
| Blocs | `DELETE` | `/api/blocks/{id}` | Supprimer bloc + enfants en cascade (`204`) |

## Règles critiques (ne pas enfreindre)
- **Toujours filtrer les blocs avec `?page.id={id}`**, jamais `?page={iri}` (`page` est réservé à la pagination numérique API Platform `>= 1`).
- **Relations envoyées en IRI JSON-LD** : `page: "/api/pages/1"`, `parent: "/api/blocks/10"` ou `null` pour un bloc racine.
- **Anti-cycle sur `Block.parent`** : définir un bloc comme son propre parent ou comme enfant d'un de ses descendants renvoie `422`. Afficher l'erreur proprement dans l'UI.
- **Tri des enfants** : `children` est déjà ordonné côté back par `position ASC, id ASC`.

## Modèle de données
### `Page`
- `id` (int, ro), `@id` (string IRI, ro), `title` (string), `slug` (string unique), `blocks` (array)

### `Block`
- `id` (int, ro), `@id` (string IRI, ro)
- `page` (IRI requis), `parent` (IRI nullable), `children` (array)
- `type` (enum `BlockType` : `heading`, `paragraph`, `callout` — vérifier `App\Enum\BlockType` si étendu)
- `content` (string, non vide), `position` (int `>= 0`)
- `metadata` (objet JSON libre, ex. `{ "director": "Jean-Luc Godard", "year": 1964 }`)
- `createdAt`, `updatedAt` (ISO-8601, ro)

## Gestion des erreurs HTTP
- `400` : JSON ou paramètre de pagination invalide
- `404` : ressource introuvable (y compris bloc supprimé en cascade)
- `422` : validation échouée (`content` vide, `position < 0`, ou cycle détecté sur `parent`)

## Conventions Frontend attendues
1. Centraliser les requêtes dans un client typé (`apiFetch`) injectant `Accept: application/ld+json` et basculant sur `application/merge-patch+json` pour `PATCH`.
2. Afficher l'arbre de blocs de manière récursive via `children`.
3. Rendre `metadata` sous forme de badges/fiches contextuelles sur les blocs `callout`.
4. Demander confirmation avant `DELETE /api/pages/{id}` en précisant la suppression en cascade des blocs.

## Vérification Backend (référence)
- Tests : `php bin/phpunit` (6 tests, 31 assertions OK)
- Analyse statique : `.\vendor\bin\phpstan.bat analyse --memory-limit=512M` (level 6, 0 erreur)