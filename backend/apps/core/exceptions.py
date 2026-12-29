from typing import Any


class ApplicationError(Exception):
    """A broken business rule, raised by a service. The message is shown to the player."""

    def __init__(self, message: str, extra: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.extra = extra or {}
