"""WhatsApp Desktop automation tools (deep links + Windows UI Automation)."""

from __future__ import annotations

import re
import time
from collections.abc import Callable
from typing import Any
from urllib.parse import quote

from skydesk.agent.registry import Tool, ToolRegistry
from skydesk.config import Settings, save_settings
from skydesk.platform_utils import IS_WINDOWS, open_url
from skydesk.safety import RiskLevel


def normalize_phone(raw: str) -> str:
    """Strip spaces, dashes, and parentheses, keeping digits and optional leading '+'."""
    cleaned = raw.strip()
    has_plus = cleaned.startswith("+")
    digits = re.sub(r"\D", "", cleaned)
    if not digits:
        return ""
    return f"+{digits}" if has_plus else digits


def resolve_contact(
    contact: str, contacts: dict[str, str]
) -> tuple[str, str | None]:
    """Return (display_name, phone_digits_or_none) from saved contacts or raw number."""
    query = contact.strip()
    if not query:
        return "", None

    # Exact or case-insensitive contact lookup.
    lower_map = {k.lower(): (k, v) for k, v in contacts.items()}
    if query.lower() in lower_map:
        name, num = lower_map[query.lower()]
        return name, normalize_phone(num).lstrip("+")

    # Partial match if unique.
    partial = [pair for key, pair in lower_map.items() if query.lower() in key]
    if len(partial) == 1:
        name, num = partial[0]
        return name, normalize_phone(num).lstrip("+")

    # Treat as phone number if it contains at least 7 digits.
    digits = re.sub(r"\D", "", query)
    if len(digits) >= 7:
        return query, digits

    return query, None


def _windows_uia_click_whatsapp_button(
    contact_name: str,
    button_keywords: tuple[str, ...],
    press_enter_only: bool = False,
) -> tuple[bool, str]:
    """Use Windows UI Automation (pywinauto) to locate contact and trigger action."""
    if not IS_WINDOWS:
        return False, "Windows UI Automation requires Windows with WhatsApp Desktop installed."

    try:
        from pywinauto import Desktop  # type: ignore
        import pyautogui  # type: ignore
    except ImportError:
        return False, "Install pywinauto and pyautogui on Windows for automated button clicking."

    try:
        desktop = Desktop(backend="uia")
        wa_win = None
        for win in desktop.windows():
            if "whatsapp" in (win.window_text() or "").lower():
                wa_win = win
                break
        if wa_win is None:
            return False, "WhatsApp Desktop window not found."

        wa_win.set_focus()
        time.sleep(0.4)

        if press_enter_only:
            pyautogui.press("enter")
            return True, "Sent message via Enter key in WhatsApp Desktop."

        # If a contact name was supplied without a phone number, use WhatsApp search box.
        if contact_name:
            pyautogui.hotkey("ctrl", "f")
            time.sleep(0.25)
            pyautogui.write(contact_name, interval=0.03)
            time.sleep(0.8)
            pyautogui.press("down")
            time.sleep(0.15)
            pyautogui.press("enter")
            time.sleep(0.5)

        for desc in wa_win.descendants():
            name = (desc.window_text() or "").lower()
            ctrl_type = (desc.element_info.control_type or "").lower()
            if ctrl_type == "button" and any(kw in name for kw in button_keywords):
                desc.click_input()
                return True, f"Clicked '{desc.window_text()}' in WhatsApp Desktop."

        return (
            False,
            f"Opened WhatsApp chat, but could not locate button matching {button_keywords}. "
            "WhatsApp UI labels may vary by version.",
        )
    except Exception as exc:
        return False, f"WhatsApp UI automation error: {exc}"


class WhatsAppController:
    """Testable controller wrapping deep links and Windows UIA actions."""

    def __init__(
        self,
        settings: Settings,
        url_opener: Callable[[str], str] = open_url,
        uia_action: Callable[..., tuple[bool, str]] = _windows_uia_click_whatsapp_button,
    ) -> None:
        self.settings = settings
        self.url_opener = url_opener
        self.uia_action = uia_action

    def save_contact(self, name: str, phone: str) -> dict[str, Any]:
        clean_name = name.strip()
        clean_phone = normalize_phone(phone)
        if not clean_name or len(re.sub(r"\D", "", clean_phone)) < 7:
            return {"ok": False, "error": "Provide a valid contact name and phone number with country code."}
        self.settings.whatsapp_contacts[clean_name] = clean_phone
        save_settings(self.settings)
        return {"ok": True, "saved": {clean_name: clean_phone}}

    def send_message(self, contact: str, message: str, auto_send: bool = True) -> dict[str, Any]:
        if not message.strip():
            return {"ok": False, "error": "Message cannot be empty."}
        display_name, phone = resolve_contact(contact, self.settings.whatsapp_contacts)
        if phone:
            uri = f"whatsapp://send?phone={phone}&text={quote(message)}"
            self.url_opener(uri)
            if auto_send and IS_WINDOWS:
                time.sleep(1.2)
                sent, note = self.uia_action(display_name, (), press_enter_only=True)
                return {
                    "ok": True,
                    "contact": display_name,
                    "uri": uri,
                    "auto_sent": sent,
                    "message": note,
                }
            return {
                "ok": True,
                "contact": display_name,
                "uri": uri,
                "auto_sent": False,
                "message": f"Opened WhatsApp draft message to {display_name}.",
            }
        # No phone number: launch WhatsApp and try searching by name on Windows.
        self.url_opener("whatsapp:")
        return {
            "ok": False,
            "error": (
                f"No phone number saved for '{display_name}'. "
                "Save it with whatsapp_save_contact or give the phone number with country code."
            ),
        }

    def start_call(self, contact: str, video: bool = False) -> dict[str, Any]:
        call_type = "video call" if video else "voice call"
        display_name, phone = resolve_contact(contact, self.settings.whatsapp_contacts)
        if not display_name:
            return {"ok": False, "error": "Contact name or phone number is required."}

        uri = f"whatsapp://send?phone={phone}" if phone else "whatsapp:"
        self.url_opener(uri)

        keywords = ("video call", "video") if video else ("voice call", "audio call", "call")
        search_target = "" if phone else display_name
        if IS_WINDOWS:
            time.sleep(1.2)
            clicked, note = self.uia_action(search_target, keywords)
            return {
                "ok": clicked,
                "contact": display_name,
                "call_type": call_type,
                "uri": uri,
                "message": note,
            }

        return {
            "ok": True,
            "contact": display_name,
            "call_type": call_type,
            "uri": uri,
            "automated_click": False,
            "message": (
                f"Prepared WhatsApp {call_type} URI for {display_name}. "
                "On Windows, SkyDesk will also click the call button automatically via UI Automation."
            ),
        }


def register_whatsapp_tools(
    registry: ToolRegistry,
    settings: Settings,
    controller: WhatsAppController | None = None,
) -> WhatsAppController:
    ctrl = controller or WhatsAppController(settings)

    registry.register(
        Tool(
            name="whatsapp_save_contact",
            description="Save a WhatsApp contact name and phone number (with country code) for fast voice calling.",
            parameters={
                "type": "object",
                "properties": {
                    "name": {"type": "string", "description": "Contact display name."},
                    "phone": {"type": "string", "description": "Phone number with country code, e.g. +919876543210."},
                },
                "required": ["name", "phone"],
            },
            handler=ctrl.save_contact,
            risk=RiskLevel.MEDIUM,
            category="whatsapp",
        )
    )
    registry.register(
        Tool(
            name="whatsapp_send_message",
            description="Send a WhatsApp message via WhatsApp Desktop.",
            parameters={
                "type": "object",
                "properties": {
                    "contact": {"type": "string", "description": "Contact name or phone number."},
                    "message": {"type": "string", "description": "Message text to send."},
                    "auto_send": {"type": "boolean", "description": "Press Enter automatically on Windows."},
                },
                "required": ["contact", "message"],
            },
            handler=ctrl.send_message,
            risk=RiskLevel.HIGH,
            category="whatsapp",
        )
    )
    registry.register(
        Tool(
            name="whatsapp_voice_call",
            description="Start a WhatsApp voice call to a contact or phone number.",
            parameters={
                "type": "object",
                "properties": {"contact": {"type": "string", "description": "Contact name or phone number."}},
                "required": ["contact"],
            },
            handler=lambda contact: ctrl.start_call(contact, video=False),
            risk=RiskLevel.HIGH,
            category="whatsapp",
        )
    )
    registry.register(
        Tool(
            name="whatsapp_video_call",
            description="Start a WhatsApp video call to a contact or phone number.",
            parameters={
                "type": "object",
                "properties": {"contact": {"type": "string", "description": "Contact name or phone number."}},
                "required": ["contact"],
            },
            handler=lambda contact: ctrl.start_call(contact, video=True),
            risk=RiskLevel.HIGH,
            category="whatsapp",
        )
    )
    return ctrl
