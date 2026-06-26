import os
from fastapi import APIRouter, Depends, HTTPException
from livekit import api
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.core.database import get_db
from app.models.models import Conversation, User
from app.core.dependencies import get_current_user

router = APIRouter(prefix="/livekit", tags=["livekit"])

@router.get("/token")
async def get_livekit_token(
    room: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    api_key = os.getenv("LIVEKIT_API_KEY")
    api_secret = os.getenv("LIVEKIT_API_SECRET")
    
    if not api_key or not api_secret:
        raise HTTPException(status_code=500, detail="LiveKit credentials not configured")

    try:
        conversation_id = int(room)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid room") from exc

    result = await db.execute(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.user_id == current_user.id,
        )
    )
    if not result.scalars().first():
        raise HTTPException(status_code=404, detail="Conversation not found")

    token = api.AccessToken(api_key, api_secret) \
        .with_identity(f"user-{current_user.id}") \
        .with_name(current_user.username) \
        .with_grants(api.VideoGrants(
            room_join=True,
            room=room,
        ))
    return {"token": token.to_jwt()}
