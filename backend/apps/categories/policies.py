from django.db import models

from apps.categories.models import Category
from apps.users.models import User


class CategoryAccess(models.TextChoices):
    OPEN = "open"
    USED_UP = "used_up"  # today's words are gone
    LOCKED = "locked"  # needs a higher role than signing in gives


def role_reaches(*, user: User, required_role: str) -> bool:
    """Whether the player's role is `required_role` or a higher one. Never for an inactive account."""
    order = Category.RequiredRole.values
    return user.is_active and order.index(user.role) >= order.index(required_role)


class CategoryPolicy:
    """Rows must come from `category_list_with_usage`, which annotates `used_today`."""

    @staticmethod
    def words_left(*, user: User, category: Category) -> int | None:
        """Words left today, or None when there is no limit for this user."""
        basic = Category.RequiredRole.BASIC
        if category.required_role != basic or user.role != basic or category.daily_limit is None:
            return None
        return max(0, category.daily_limit - category.used_today)

    @staticmethod
    def access(*, user: User, category: Category) -> CategoryAccess:
        if not role_reaches(user=user, required_role=category.required_role):
            return CategoryAccess.LOCKED
        if CategoryPolicy.words_left(user=user, category=category) == 0:
            return CategoryAccess.USED_UP
        return CategoryAccess.OPEN


class ContentPolicy:
    """Who may change categories and words."""

    @staticmethod
    def can_manage(*, user: User) -> bool:
        return user.is_active and user.role == User.Role.ADMIN
