from typing import Any

from rest_framework.pagination import PageNumberPagination
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.serializers import Serializer
from rest_framework.views import APIView


class Pagination(PageNumberPagination):
    """`?page=1&page_size=50`, at most 200, answered as `{"count", "results"}`."""

    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 200
    invalid_page_message = "Ta stranica ne postoji."

    def get_paginated_response(self, data: Any) -> Response:
        return Response({"count": self.page.paginator.count, "results": data})


def paginated_response(
    *,
    serializer_class: type[Serializer],
    rows: Any,
    request: Request,
    view: APIView,
    context: dict[str, Any] | None = None,
) -> Response:
    paginator = Pagination()
    page = paginator.paginate_queryset(rows, request, view=view)
    return paginator.get_paginated_response(serializer_class(page, many=True, context=context or {}).data)
