"""Transactional emails. The logo is attached inline (Content-ID), so it shows without loading remote images."""

from email.mime.image import MIMEImage
from pathlib import Path
from urllib.parse import urlencode

from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import EmailMultiAlternatives
from django.template.loader import render_to_string
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode

LOGO = Path(__file__).resolve().parent / "assets" / "waha-logo.png"


def password_reset_url(user) -> str:
    query = urlencode({"uid": urlsafe_base64_encode(force_bytes(user.pk)), "token": default_token_generator.make_token(user)})
    return f"{settings.FRONTEND_URL}/reset-password?{query}"


def send_password_reset(user) -> None:
    context = {
        "name": user.first_name or user.email,
        "email": user.email,
        "reset_url": password_reset_url(user),
        "expires_minutes": settings.PASSWORD_RESET_TIMEOUT // 60,
    }
    message = EmailMultiAlternatives(
        subject="Reset your Waha Residences password",
        body=render_to_string("accounts/email/password_reset.txt", context),
        from_email=settings.DEFAULT_FROM_EMAIL,
        to=[user.email],
    )
    message.attach_alternative(render_to_string("accounts/email/password_reset.html", context), "text/html")
    message.mixed_subtype = "related"  # keeps the inline logo with the HTML part instead of listing it as an attachment
    logo = MIMEImage(LOGO.read_bytes(), _subtype="png")
    logo.add_header("Content-ID", "<waha-logo>")
    logo.add_header("Content-Disposition", "inline", filename="waha-logo.png")
    message.attach(logo)
    message.send()
