from apps.users.models import User


class UserPolicy:
    """Who may change and delete accounts."""

    @staticmethod
    def can_manage(*, user: User) -> bool:
        return user.is_active and user.role == User.Role.ADMIN
