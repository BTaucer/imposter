from django.urls import path

from apps.categories.apis import CategoryListApi, TabooDrawApi, WordDrawApi, WordFeedbackApi

urlpatterns = [
    path("categories/", CategoryListApi.as_view(), name="category-list"),
    path("words/draw/", WordDrawApi.as_view(), name="word-draw"),
    path("words/taboo/", TabooDrawApi.as_view(), name="taboo-draw"),
    path("words/feedback/", WordFeedbackApi.as_view(), name="word-feedback"),
]
