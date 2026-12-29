from django.contrib.admin.apps import AdminConfig


class ImposterAdminConfig(AdminConfig):
    default_site = "apps.core.admin_site.ImposterAdminSite"
