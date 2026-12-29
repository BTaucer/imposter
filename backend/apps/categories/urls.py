from django.urls import path

from apps.categories.apis import CategoryListApi, WordDrawApi, WordFeedbackApi

urlpatterns = [
    path("categories/", CategoryListApi.as_view(), name="category-list"),
    path("words/draw/", WordDrawApi.as_view(), name="word-draw"),
    path("words/feedback/", WordFeedbackApi.as_view(), name="word-feedback"),
]
