<?php

declare(strict_types=1);

namespace App\Entity;

use ApiPlatform\Doctrine\Orm\Filter\SearchFilter;
use ApiPlatform\Metadata\ApiFilter;
use ApiPlatform\Metadata\ApiResource;
use ApiPlatform\Metadata\Delete;
use ApiPlatform\Metadata\Get;
use ApiPlatform\Metadata\GetCollection;
use ApiPlatform\Metadata\Patch;
use ApiPlatform\Metadata\Post;
use App\Enum\BlockType;
use Doctrine\Common\Collections\ArrayCollection;
use Doctrine\Common\Collections\Collection;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Serializer\Attribute\Groups;
use Symfony\Component\Validator\Constraints as Assert;
use Symfony\Component\Validator\Context\ExecutionContextInterface;

#[ORM\Entity]
#[ORM\Table(name: 'blocks')]
#[ORM\HasLifecycleCallbacks]
#[ApiResource(
    operations: [
        new GetCollection(),
        new Post(),
        new Get(),
        new Patch(),
        new Delete(),
    ],
    normalizationContext: ['groups' => ['block:read']],
    denormalizationContext: ['groups' => ['block:write']],
)]
#[ApiFilter(SearchFilter::class, properties: ['page.id' => 'exact', 'type' => 'exact'])]
class Block
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column]
    #[Groups(['block:read', 'page:read'])]
    /** @phpstan-ignore property.unusedType */
    private ?int $id = null;

    #[ORM\ManyToOne(targetEntity: Page::class, inversedBy: 'blocks')]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    #[Groups(['block:read', 'block:write'])]
    private ?Page $page = null;

    #[ORM\ManyToOne(targetEntity: self::class, inversedBy: 'children')]
    #[ORM\JoinColumn(nullable: true, onDelete: 'CASCADE')]
    #[Groups(['block:read', 'block:write'])]
    private ?self $parent = null;

    /**
     * @var Collection<int, self>
     */
    #[ORM\OneToMany(targetEntity: self::class, mappedBy: 'parent')]
    #[ORM\OrderBy(['position' => 'ASC', 'id' => 'ASC'])]
    #[Groups(['block:read', 'page:read'])]
    private Collection $children;

    #[ORM\Column(enumType: BlockType::class)]
    #[Groups(['block:read', 'block:write', 'page:read'])]
    private BlockType $type = BlockType::PARAGRAPH;

    #[ORM\Column(type: Types::TEXT)]
    #[Assert\NotBlank]
    #[Groups(['block:read', 'block:write', 'page:read'])]
    private string $content = '';

    /**
     * @var array<string, mixed>
     */
    #[ORM\Column(type: Types::JSON)]
    #[Groups(['block:read', 'block:write', 'page:read'])]
    private array $metadata = [];

    #[ORM\Column]
    #[Assert\PositiveOrZero]
    #[Groups(['block:read', 'block:write', 'page:read'])]
    private int $position = 0;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    #[Groups(['block:read'])]
    private \DateTimeImmutable $createdAt;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    #[Groups(['block:read'])]
    private \DateTimeImmutable $updatedAt;

    public function __construct()
    {
        $now = new \DateTimeImmutable();
        $this->createdAt = $now;
        $this->updatedAt = $now;
        $this->children = new ArrayCollection();
    }

    #[ORM\PreUpdate]
    public function onPreUpdate(): void
    {
        $this->updatedAt = new \DateTimeImmutable();
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getPage(): ?Page
    {
        return $this->page;
    }

    public function setPage(?Page $page): self
    {
        $this->page = $page;
        return $this;
    }

    public function getParent(): ?self
    {
        return $this->parent;
    }

    public function setParent(?self $parent): self
    {
        $this->parent = $parent;
        return $this;
    }

    /**
     * @return Collection<int, self>
     */
    public function getChildren(): Collection
    {
        return $this->children;
    }

    public function getType(): BlockType
    {
        return $this->type;
    }

    public function setType(BlockType $type): self
    {
        $this->type = $type;
        return $this;
    }

    public function getContent(): string
    {
        return $this->content;
    }

    public function setContent(string $content): self
    {
        $this->content = $content;
        return $this;
    }

    /**
     * @return array<string, mixed>
     */
    public function getMetadata(): array
    {
        return $this->metadata;
    }

    /**
     * @param array<string, mixed> $metadata
     */
    public function setMetadata(array $metadata): self
    {
        $this->metadata = $metadata;
        return $this;
    }

    public function getPosition(): int
    {
        return $this->position;
    }

    public function setPosition(int $position): self
    {
        $this->position = $position;
        return $this;
    }

    public function getCreatedAt(): \DateTimeImmutable
    {
        return $this->createdAt;
    }

    public function getUpdatedAt(): \DateTimeImmutable
    {
        return $this->updatedAt;
    }

    #[Assert\Callback]
    public function validateNoParentCycle(ExecutionContextInterface $context): void
    {
        $parent = $this->parent;
        if ($parent === null) {
            return;
        }

        // Un bloc ne peut pas être son propre parent
        if ($parent === $this || ($this->id !== null && $parent->getId() === $this->id)) {
            $context->buildViolation('Un bloc ne peut pas être son propre parent.')
                ->atPath('parent')
                ->addViolation();

            return;
        }

        // Remonter la chaîne des ancêtres pour détecter un cycle
        $visited = [];
        $current = $parent;
        while ($current !== null) {
            if ($current === $this || ($this->id !== null && $current->getId() === $this->id)) {
                $context->buildViolation('Cycle détecté : un bloc ne peut pas avoir un de ses descendants comme parent.')
                    ->atPath('parent')
                    ->addViolation();

                return;
            }

            $key = $current->getId() !== null ? 'id:' . $current->getId() : 'obj:' . spl_object_id($current);
            if (isset($visited[$key])) {
                $context->buildViolation('Cycle détecté dans la hiérarchie des blocs.')
                    ->atPath('parent')
                    ->addViolation();

                return;
            }

            $visited[$key] = true;
            $current = $current->getParent();
        }
    }
}