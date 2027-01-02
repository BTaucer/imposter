from django.urls import path

from apps.manage import apis


def _texts(prefix: str, kind: apis.TextKind, name: str) -> list:
    """The endpoints of hints or forbidden words, which are the same."""
    return [
        path(f"words/<int:word_id>/{prefix}/", apis.WordTextCreateApi.as_view(kind=kind), name=f"manage-word-{name}"),
        path(f"{prefix}/", apis.TextListApi.as_view(kind=kind), name=f"manage-{name}-list"),
        path(f"{prefix}/use/", apis.TextUseApi.as_view(kind=kind), name=f"manage-{name}-use"),
        path(f"{prefix}/<int:item_id>/", apis.TextDetailApi.as_view(kind=kind), name=f"manage-{name}-detail"),
    ]


urlpatterns = [
    path("meta/", apis.MetaApi.as_view(), name="manage-meta"),
    path("stats/", apis.StatsApi.as_view(), name="manage-stats"),
    path("categories/", apis.CategoryListApi.as_view(), name="manage-category-list"),
    path("categories/order/", apis.CategoryOrderApi.as_view(), name="manage-category-order"),
    path("categories/<int:category_id>/", apis.CategoryDetailApi.as_view(), name="manage-category-detail"),
    path("words/", apis.WordListApi.as_view(), name="manage-word-list"),
    path("words/bulk/", apis.WordBulkCreateApi.as_view(), name="manage-word-bulk"),
    path("words/<int:word_id>/", apis.WordDetailApi.as_view(), name="manage-word-detail"),
    *_texts("hints", apis.HINTS, "hint"),
    *_texts("forbidden", apis.FORBIDDEN, "forbidden"),
    path("trio-cards/", apis.TrioCardListApi.as_view(), name="manage-trio-card-list"),
    path("trio-cards/<int:card_id>/", apis.TrioCardDetailApi.as_view(), name="manage-trio-card-detail"),
    path("feedback/", apis.WordFeedbackListApi.as_view(), name="manage-feedback-list"),
    path("feedback/<int:feedback_id>/", apis.WordFeedbackDetailApi.as_view(), name="manage-feedback-detail"),
    path("users/", apis.UserListApi.as_view(), name="manage-user-list"),
    path("users/<int:user_id>/", apis.UserDetailApi.as_view(), name="manage-user-detail"),
    path("users/<int:user_id>/sign-out/", apis.UserSignOutApi.as_view(), name="manage-user-sign-out"),
    path("sessions/", apis.SessionListApi.as_view(), name="manage-session-list"),
    path("sessions/<str:session_id>/", apis.SessionDetailApi.as_view(), name="manage-session-detail"),
    path("rooms/", apis.RoomListApi.as_view(), name="manage-room-list"),
    path("rooms/<int:room_id>/close/", apis.RoomCloseApi.as_view(), name="manage-room-close"),
    path("games/", apis.GameListApi.as_view(), name="manage-game-list"),
    path("games/<int:game_id>/", apis.GameDetailApi.as_view(), name="manage-game-detail"),
]
