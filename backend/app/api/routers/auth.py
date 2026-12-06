"""
CarbonLedger AI — Authentication Router
========================================
Proxies email/password sign-in, sign-up, and token refresh to Supabase Auth
so the frontend never needs to ask users for raw JWT tokens.
"""

from __future__ import annotations

import asyncio
from typing import Any, Dict, Optional

import httpx
from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, EmailStr, Field

from app.core.config import get_settings
from app.core.logging import get_logger

router = APIRouter(prefix="/auth", tags=["Authentication"])
logger = get_logger(__name__)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=6)


class SignupRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=6)
    full_name: Optional[str] = Field(default=None, max_length=120)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(..., min_length=10)


class AuthTokenResponse(BaseModel):
    access_token: str
    refresh_token: Optional[str] = None
    token_type: str = "bearer"
    expires_in: Optional[int] = None
    user: Optional[Dict[str, Any]] = None
    message: Optional[str] = None


def _get_supabase_auth_config() -> tuple[str, str]:
    settings = get_settings()
    base_url = (settings.supabase_url or "").strip().rstrip("/")
    api_key = (settings.supabase_anon_key or settings.supabase_service_key or "").strip()
    if not base_url or not api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Supabase authentication is not configured on the server "
                "(missing SUPABASE_URL or SUPABASE_ANON_KEY/SUPABASE_SERVICE_KEY)."
            ),
        )
    return base_url, api_key


async def _post_supabase_auth(path: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    base_url, api_key = _get_supabase_auth_config()
    url = f"{base_url}/auth/v1/{path}"
    headers = {
        "apikey": api_key,
        "Content-Type": "application/json",
    }

    last_exc: Optional[httpx.RequestError] = None
    resp: Optional[httpx.Response] = None
    max_attempts = 3
    for attempt in range(1, max_attempts + 1):
        try:
            # Force IPv4 and disable inherited proxy env vars so Docker containers
            # don't stall on IPv6 or stale host proxies after system sleep/wake.
            transport = httpx.AsyncHTTPTransport(local_address="0.0.0.0", retries=1)
            timeout = httpx.Timeout(connect=10.0, read=20.0, write=10.0, pool=10.0)
            async with httpx.AsyncClient(
                timeout=timeout,
                transport=transport,
                trust_env=False,
            ) as client:
                resp = await client.post(url, json=payload, headers=headers)
            break
        except httpx.RequestError as exc:
            last_exc = exc
            logger.warning(
                "Supabase auth request attempt failed",
                path=path,
                attempt=attempt,
                error_type=type(exc).__name__,
                error=repr(exc),
            )
            if attempt < max_attempts:
                await asyncio.sleep(0.5 * attempt)

    if resp is None:
        logger.error(
            "Supabase auth request exhausted retries",
            path=path,
            error=repr(last_exc),
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to reach authentication provider.",
        ) from last_exc

    data = resp.json() if resp.content else {}
    if resp.status_code >= 400:
        msg = (
            data.get("error_description")
            or data.get("msg")
            or data.get("message")
            or data.get("error")
            or "Authentication failed."
        )
        raise HTTPException(status_code=resp.status_code, detail=msg)
    return data


@router.post("/login", response_model=AuthTokenResponse)
async def login(body: LoginRequest) -> AuthTokenResponse:
    """Sign in with email and password via Supabase Auth."""
    data = await _post_supabase_auth(
        "token?grant_type=password",
        {"email": body.email, "password": body.password},
    )
    access_token = data.get("access_token")
    if not access_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    return AuthTokenResponse(
        access_token=access_token,
        refresh_token=data.get("refresh_token"),
        token_type=data.get("token_type", "bearer"),
        expires_in=data.get("expires_in"),
        user=data.get("user"),
    )


@router.post("/signup", response_model=AuthTokenResponse, status_code=status.HTTP_201_CREATED)
async def signup(body: SignupRequest) -> AuthTokenResponse:
    """Create a new account with email and password via Supabase Auth."""
    payload: Dict[str, Any] = {"email": body.email, "password": body.password}
    if body.full_name and body.full_name.strip():
        payload["data"] = {"full_name": body.full_name.strip()}

    data = await _post_supabase_auth("signup", payload)
    access_token = data.get("access_token") or (data.get("session") or {}).get("access_token")
    if not access_token:
        # Email confirmation may be enabled in Supabase
        return AuthTokenResponse(
            access_token="",
            user=data.get("user") or data,
            message="Account created. Please check your email to confirm your address before signing in.",
        )
    return AuthTokenResponse(
        access_token=access_token,
        refresh_token=data.get("refresh_token") or (data.get("session") or {}).get("refresh_token"),
        token_type=data.get("token_type", "bearer"),
        expires_in=data.get("expires_in"),
        user=data.get("user"),
    )


@router.post("/refresh", response_model=AuthTokenResponse)
async def refresh_token(body: RefreshRequest) -> AuthTokenResponse:
    """Refresh an expired Supabase access token using a refresh token."""
    data = await _post_supabase_auth(
        "token?grant_type=refresh_token",
        {"refresh_token": body.refresh_token},
    )
    access_token = data.get("access_token")
    if not access_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Failed to refresh session.",
        )
    return AuthTokenResponse(
        access_token=access_token,
        refresh_token=data.get("refresh_token"),
        token_type=data.get("token_type", "bearer"),
        expires_in=data.get("expires_in"),
        user=data.get("user"),
    )
