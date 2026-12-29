from apps.users.models import User


class GamePolicy:
    """Who may delete stored games."""

    @staticmethod
    def can_manage(*, user: User) -> bool:
        return user.is_active and user.role == User.Role.ADMIN
