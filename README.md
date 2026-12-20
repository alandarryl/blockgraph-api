# BlockGraph API

API REST / JSON-LD de gestion de pages et de blocs hiérarchiques (arbre parent/enfant), conçue en **PHP 8.4** avec **Symfony 8.2** et **API Platform 5.1**.

Ce projet constitue la brique back-end de gestion de contenu structuré du portfolio et servira de source de fiches lieux pour **ChronoMap Paris**.

## Stack technique

- **PHP** : 8.4 (strict types)
- **Framework** : Symfony 8.2 & API Platform 5.1 (JSON-LD / Hydra)
- **Persistance** : Doctrine ORM, Migrations, Fixtures, MariaDB (`blockgraph_db` / `blockgraph_db_test`)
- **Qualité & tests** : PHPUnit 13.5, PHPStan niveau 6
- **CORS** : `nelmio/cors-bundle` (activé sur `^/api`)

## Modèle de données

- **`Page`** : `id`, `title`, `slug` (unique), relation vers `blocks`.
- **`Block`** : `id`, `page` (relation vers `Page`), `parent` / `children` (auto-référencement, triés par `position ASC, id ASC`), `type` (enum `BlockType` : `heading`, `paragraph`, `callout`), `content`, `position`, `metadata` (JSON libre), `createdAt`, `updatedAt`.

### Règles métier clés
- **Anti-cycle sur la hiérarchie** : définir un bloc comme son propre parent ou comme enfant d'un de ses descendants renvoie `422 Unprocessable Entity`.
- **Suppression en cascade** : supprimer une `Page` supprime ses `Block` associés (`onDelete: CASCADE`).

## Endpoints principaux

| Ressource | Méthode | Endpoint | Description |
| --- | --- | --- | --- |
| Pages | `GET` | `/api/pages` | Liste paginée des pages |
| Pages | `GET` | `/api/pages?slug={slug}` | Recherche exacte par slug |
| Pages | `GET` | `/api/pages/{id}` | Détail d'une page et de ses blocs |
| Pages | `POST` | `/api/pages` | Créer une page (`201`) |
| Pages | `PATCH` | `/api/pages/{id}` | Modifier une page (`200`) |
| Pages | `DELETE` | `/api/pages/{id}` | Supprimer en cascade page + blocs (`204`) |
| Blocs | `GET` | `/api/blocks` | Liste paginée des blocs |
| Blocs | `GET` | `/api/blocks?page.id={id}&type={type}` | Filtrer par page et type de bloc |
| Blocs | `GET` | `/api/blocks/{id}` | Détail d'un bloc |
| Blocs | `POST` | `/api/blocks` | Créer un bloc racine ou enfant (`201`) |
| Blocs | `PATCH` | `/api/blocks/{id}` | Modifier contenu, position, metadata ou parent (`200`) |
| Blocs | `DELETE` | `/api/blocks/{id}` | Supprimer un bloc et ses enfants (`204`) |

> **Note API Platform** : le filtrage des blocs par page utilise `?page.id={id}` afin d'éviter la collision avec le paramètre de pagination global `?page={n}`.

### En-têtes HTTP
- `GET` / `DELETE` : `Accept: application/ld+json`
- `POST` : `Content-Type: application/ld+json` + `Accept: application/ld+json`
- `PATCH` : `Content-Type: application/merge-patch+json` + `Accept: application/ld+json`

## Installation rapide

```bash
composer install
php bin/console doctrine:migrations:migrate
php bin/console doctrine:fixtures:load