from django.urls import path

from apps.rooms import apis

urlpatterns = [
    path("", apis.RoomCreateApi.as_view(), name="room-create"),
    path("join/", apis.RoomJoinApi.as_view(), name="room-join"),
    path("current/", apis.RoomCurrentApi.as_view(), name="room-current"),
    path("current/leave/", apis.RoomLeaveApi.as_view(), name="room-leave"),
    path("current/members/", apis.RoomMemberDecideApi.as_view(), name="room-members"),
    path("current/settings/", apis.RoomSettingsApi.as_view(), name="room-settings"),
    path("current/start/", apis.RoomStartApi.as_view(), name="room-start"),
    path("current/ready/", apis.RoomReadyApi.as_view(), name="room-ready"),
    path("current/discuss/", apis.RoomDiscussApi.as_view(), name="room-discuss"),
    path("current/voting/", apis.RoomVotingApi.as_view(), name="room-voting"),
    path("current/skip/", apis.RoomSkipApi.as_view(), name="room-skip"),
    path("current/vote/", apis.RoomVoteApi.as_view(), name="room-vote"),
    path("current/guess/", apis.RoomGuessApi.as_view(), name="room-guess"),
    path("current/finish/", apis.RoomFinishApi.as_view(), name="room-finish"),
    path("current/claim/", apis.RoomClaimApi.as_view(), name="room-claim"),
]
