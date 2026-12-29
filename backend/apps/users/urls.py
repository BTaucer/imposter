from django.urls import path

from apps.users.apis import GoogleLoginCallbackView, GoogleLoginStartView, LogoutApi, UserCurrentApi

urlpatterns = [
    path("google/", GoogleLoginStartView.as_view(), name="google-login"),
    path("google/callback/", GoogleLoginCallbackView.as_view(), name="google-callback"),
    path("user/", UserCurrentApi.as_view(), name="user-current"),
    path("logout/", LogoutApi.as_view(), name="logout"),
]
