"""Test Settings"""

from .common import *  # noqa

DEBUG = True

# Exercise task workflows in the test suite. Visibility tests cover both settings.
PLANE_TASKS_ENABLED = True

# Send it in a dummy outbox
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"

INSTALLED_APPS.append(  # noqa
    "plane.tests"
)
