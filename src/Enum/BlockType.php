<?php

declare(strict_types=1);

namespace App\Enum;

enum BlockType: string
{
    case HEADING = 'heading';
    case PARAGRAPH = 'paragraph';
    case CODE = 'code';
    case IMAGE = 'image';
    case CALLOUT = 'callout';
}