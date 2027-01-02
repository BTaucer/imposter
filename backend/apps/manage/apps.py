from django.apps import AppConfig


class ManageConfig(AppConfig):
    """The admin's API, used by the admin pages of the frontend. It has no models of its own."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.manage"
    label = "manage"
