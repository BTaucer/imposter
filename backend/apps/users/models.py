from django.contrib.auth.models import AbstractBaseUser, BaseUserManager
from django.db import models

from apps.core.models import BaseModel


class UserManager(BaseUserManager["User"]):
    def create_google_user(self, *, google_id: str, email: str, name: str, avatar_url: str) -> "User":
        user = self.model(google_id=google_id, email=email, name=name, avatar_url=avatar_url)
        user.set_unusable_password()
        user.full_clean()
        user.save(using=self._db)
        return user


class User(BaseModel, AbstractBaseUser):
    """A person who signed in with Google, the only way to get an account."""

    class Role(models.TextChoices):
        BASIC = "basic", "Basic"
        PREMIUM = "premium", "Premium"
        ADMIN = "admin", "Admin"

    # Google's stable id ("sub"). The e-mail is not the key because it can change.
    google_id = models.CharField(max_length=255, unique=True)
    email = models.EmailField()
    name = models.CharField(max_length=255, blank=True)
    avatar_url = models.URLField(max_length=1000, blank=True)
    is_active = models.BooleanField(default=True)
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.BASIC)

    USERNAME_FIELD = "google_id"
    EMAIL_FIELD = "email"
    REQUIRED_FIELDS = ["email"]

    objects = UserManager()

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(role__in=["basic", "premium", "admin"]), name="user_role_valid"),
        ]

    def __str__(self) -> str:
        return self.email

    def get_short_name(self) -> str:
        return self.name or self.email

    @property
    def is_staff(self) -> bool:
        """May use the Django admin, which asks for this name."""
        return self.role == self.Role.ADMIN

    # What the admin asks. Admins may do everything in it; there are no finer permissions.
    def has_perm(self, perm: str, obj: object | None = None) -> bool:
        return self.is_active and self.is_staff

    def has_module_perms(self, app_label: str) -> bool:
        return self.is_active and self.is_staff
