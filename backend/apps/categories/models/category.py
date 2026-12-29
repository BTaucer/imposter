from django.db import models

from apps.core.models import BaseModel


class CategoryIcon(models.TextChoices):
    """Lucide icon names (browse them at https://lucide.dev/icons).

    Keep in sync with CATEGORY_ICONS in frontend/lib/category-icons.ts. To add
    one: add it here, add the same key there, run makemigrations.
    """

    SHAPES = "shapes", "Shapes (default)"
    UTENSILS = "utensils", "Utensils (food)"
    PAW_PRINT = "paw-print", "Paw print (animals)"
    MAP_PIN = "map-pin", "Map pin (places)"
    HOUSE = "house", "House (things)"
    BRIEFCASE = "briefcase", "Briefcase (jobs)"
    VOLLEYBALL = "volleyball", "Volleyball (sport)"
    FLAG = "flag", "Flag"
    SMARTPHONE = "smartphone", "Smartphone (technology)"
    WAND_SPARKLES = "wand-sparkles", "Magic wand (fantasy)"
    LIGHTBULB = "lightbulb", "Light bulb (ideas)"
    MUSIC = "music", "Music"
    FILM = "film", "Film"
    CAR = "car", "Car"
    PLANE = "plane", "Plane"
    BOOK_OPEN = "book-open", "Book"
    PALETTE = "palette", "Palette (art)"
    HEART = "heart", "Heart"
    TROPHY = "trophy", "Trophy"
    GAMEPAD_2 = "gamepad-2", "Gamepad (games)"
    LEAF = "leaf", "Leaf (nature)"
    GLOBE = "globe", "Globe (world)"
    SHIRT = "shirt", "Shirt (clothes)"
    STAR = "star", "Star"


class CategoryQuerySet(models.QuerySet["Category"]):
    def active(self) -> "CategoryQuerySet":
        return self.filter(active=True)


class Category(BaseModel):
    """A category of words."""

    class RequiredRole(models.TextChoices):
        """Declared from the lowest up: a role also plays what the ones before it play."""

        BASIC = "basic", "Basic"
        PREMIUM = "premium", "Premium"
        ADMIN = "admin", "Admin"

    name = models.CharField(max_length=60, unique=True)
    icon = models.CharField(
        max_length=32,
        choices=CategoryIcon.choices,
        default=CategoryIcon.SHAPES,
        help_text="Lucide icon name, see https://lucide.dev/icons",
    )
    required_role = models.CharField(
        max_length=10,
        choices=RequiredRole.choices,
        default=RequiredRole.BASIC,
        help_text="The lowest role that may play the category; Basic means any signed-in user.",
    )
    daily_limit = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        default=None,
        help_text="Words a day for each basic user when the required role is Basic; empty means no limit.",
    )
    position = models.PositiveSmallIntegerField(default=0)
    active = models.BooleanField(default=True)

    objects = CategoryQuerySet.as_manager()

    class Meta:
        verbose_name_plural = "categories"
        constraints = [
            models.CheckConstraint(
                condition=models.Q(required_role__in=["basic", "premium", "admin"]),
                name="category_required_role_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(daily_limit__gte=1), name="category_daily_limit_positive"
            ),
        ]

    def __str__(self) -> str:
        return self.name
