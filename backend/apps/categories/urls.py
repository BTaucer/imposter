from django.urls import path

from apps.categories.apis import CardDrawApi, CategoryListApi, TrioCardDrawApi, WordDrawApi, WordFeedbackApi

urlpatterns = [
    path("categories/", CategoryListApi.as_view(), name="category-list"),
    path("words/draw/", WordDrawApi.as_view(), name="word-draw"),
    path("words/cards/", CardDrawApi.as_view(), name="card-draw"),
    path("words/feedback/", WordFeedbackApi.as_view(), name="word-feedback"),
    path("trio/cards/", TrioCardDrawApi.as_view(), name="trio-card-draw"),
]
