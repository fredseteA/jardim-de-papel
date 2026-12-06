"""Stable asset identifiers, never client-supplied image URLs.

Illustrations are intentionally deferred; the UI keeps its existing avatar fallback.
"""
from typing import Literal

AvatarKey = Literal['book', 'rabbit', 'fox', 'owl', 'deer', 'bird', 'flower']
AVATARS = (
    ('book', 'Livro'), ('rabbit', 'Coelho'), ('fox', 'Raposa'),
    ('owl', 'Coruja'), ('deer', 'Cervo'), ('bird', 'Passarinho'), ('flower', 'Flor'),
)
DEFAULT_AVATAR = 'book'
