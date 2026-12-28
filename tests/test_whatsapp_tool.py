"""Tests for WhatsApp contact resolution, deep links, and call workflow."""

from skydesk.config import Settings
from skydesk.tools.whatsapp import WhatsAppController, normalize_phone, resolve_contact


def test_normalize_and_resolve_contact() -> None:
    assert normalize_phone("+91 98765-43210") == "+919876543210"
    contacts = {"Rahul Sharma": "+91 98765 43210", "Mom": "+919999988888"}
    name, phone = resolve_contact("rahul", contacts)
    assert name == "Rahul Sharma"
    assert phone == "919876543210"


def test_whatsapp_video_call_and_message_deep_links() -> None:
    settings = Settings()
    settings.whatsapp_contacts["Rahul"] = "+919876543210"
    opened_urls: list[str] = []

    ctrl = WhatsAppController(
        settings=settings,
        url_opener=lambda url: (opened_urls.append(url) or f"Opened {url}"),
        uia_action=lambda *_args, **_kw: (True, "Clicked Video call"),
    )

    msg_res = ctrl.send_message("Rahul", "On my way!", auto_send=False)
    assert msg_res["ok"] is True
    assert "whatsapp://send?phone=919876543210&text=On%20my%20way%21" in opened_urls[0]

    call_res = ctrl.start_call("Rahul", video=True)
    assert call_res["ok"] is True
    assert call_res["call_type"] == "video call"
    assert opened_urls[1] == "whatsapp://send?phone=919876543210"


def test_whatsapp_message_unknown_contact_guides_user() -> None:
    settings = Settings()
    ctrl = WhatsAppController(settings=settings, url_opener=lambda url: url)
    res = ctrl.send_message("Unknown Person", "Hi")
    assert res["ok"] is False
    assert "No phone number saved" in res["error"]
