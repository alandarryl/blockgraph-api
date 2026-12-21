<?php

declare(strict_types=1);

namespace App\Controller;

use App\Entity\User;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Doctrine\ORM\EntityManagerInterface;
use Lexik\Bundle\JWTAuthenticationBundle\Services\JWTTokenManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\PasswordHasher\Hasher\UserPasswordHasherInterface;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Validator\ConstraintViolationInterface;
use Symfony\Component\Validator\Validator\ValidatorInterface;

final class AuthController extends AbstractController
{
    #[Route('/api/register', name: 'api_register', methods: ['POST'])]
    public function register(
        Request $request,
        EntityManagerInterface $em,
        ValidatorInterface $validator,
        UserPasswordHasherInterface $hasher,
        JWTTokenManagerInterface $jwt,
    ): JsonResponse {
        $data = json_decode($request->getContent(), true);
        if (!is_array($data)) {
            return new JsonResponse(['code' => 400, 'message' => 'Invalid JSON.'], Response::HTTP_BAD_REQUEST);
        }

        $email = is_string($data['email'] ?? null) ? $data['email'] : '';
        $password = is_string($data['password'] ?? null) ? $data['password'] : '';

        $user = (new User())->setEmail($email);

        $violations = [];
        foreach ($validator->validate($user) as $v) {
            $violations[] = $this->violation($v);
        }
        $length = mb_strlen($password);
        if ($length < 8 || $length > 200) {
            $violations[] = ['propertyPath' => 'password', 'message' => 'Le mot de passe doit contenir entre 8 et 200 caractères.'];
        }
        if ($violations) {
            return $this->invalid($violations);
        }

        $user->setPassword($hasher->hashPassword($user, $password));

        try {
            $em->persist($user);
            $em->flush();
        } catch (UniqueConstraintViolationException) {
            // Deux inscriptions simultanées avec la même adresse : la base tranche.
            return $this->invalid([['propertyPath' => 'email', 'message' => 'Un compte existe déjà avec cette adresse e-mail.']]);
        }

        return new JsonResponse(['token' => $jwt->create($user)], Response::HTTP_CREATED);
    }

    #[Route('/api/me', name: 'api_me', methods: ['GET'])]
    public function me(): JsonResponse
    {
        $user = $this->getUser();
        if (!$user instanceof User) {
            return new JsonResponse(['code' => 401, 'message' => 'JWT Token not found'], Response::HTTP_UNAUTHORIZED);
        }

        return new JsonResponse([
            'id' => $user->getId(),
            'email' => $user->getEmail(),
            'roles' => $user->getRoles(),
        ]);
    }

    /** @return array{propertyPath: string, message: string} */
    private function violation(ConstraintViolationInterface $v): array
    {
        return ['propertyPath' => $v->getPropertyPath(), 'message' => (string) $v->getMessage()];
    }

    /** @param list<array{propertyPath: string, message: string}> $violations */
    private function invalid(array $violations): JsonResponse
    {
        return new JsonResponse(
            ['title' => 'An error occurred', 'violations' => $violations],
            Response::HTTP_UNPROCESSABLE_ENTITY,
            ['Content-Type' => 'application/problem+json'],
        );
    }
}
