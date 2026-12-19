<?php

declare(strict_types=1);

namespace App\DataFixtures;

use App\Entity\Block;
use App\Entity\Page;
use App\Enum\BlockType;
use Doctrine\Bundle\FixturesBundle\Fixture;
use Doctrine\Persistence\ObjectManager;

final class AppFixtures extends Fixture
{
    public function load(ObjectManager $manager): void
    {
        $page = (new Page())
            ->setTitle('Pont-Neuf')
            ->setSlug('pont-neuf');

        $historySection = (new Block())
            ->setPage($page)
            ->setType(BlockType::HEADING)
            ->setContent('Histoire & repères')
            ->setPosition(0);

        $historyBody = (new Block())
            ->setPage($page)
            ->setParent($historySection)
            ->setType(BlockType::PARAGRAPH)
            ->setContent('Plus ancien pont de Paris encore debout, inauguré au début du XVIIe siècle.')
            ->setMetadata(['epoch' => 'medieval_to_modern', 'source' => 'Wikidata'])
            ->setPosition(0);

        $cinemaSection = (new Block())
            ->setPage($page)
            ->setType(BlockType::HEADING)
            ->setContent('Tournages (données)')
            ->setPosition(1);

        $filmBlock = (new Block())
            ->setPage($page)
            ->setParent($cinemaSection)
            ->setType(BlockType::CALLOUT)
            ->setContent('Les Amants du Pont-Neuf')
            ->setMetadata(['director' => 'Leos Carax', 'year' => 1991, 'source' => 'Ville de Paris / Wikidata'])
            ->setPosition(0);

        $manager->persist($page);
        $manager->persist($historySection);
        $manager->persist($historyBody);
        $manager->persist($cinemaSection);
        $manager->persist($filmBlock);
        $manager->flush();
    }
}