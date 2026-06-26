import os
from dotenv import load_dotenv

load_dotenv()

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.database import engine
from app.models.models import Base

from app.routers import auth, conversations, livekit, memories, rag_files


def _cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://localhost:5174")
    origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
    return origins or ["http://localhost:5173"]

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Create database tables
    async with engine.begin() as conn:
        from sqlalchemy import text
        from app.core.memory_config import MEMORY_EMBEDDING_DIMENSION
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.create_all)
        await conn.execute(text("ALTER TABLE conversations ADD COLUMN IF NOT EXISTS summary TEXT DEFAULT ''"))
        await conn.execute(text("ALTER TABLE conversations ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()"))
        await conn.execute(text("UPDATE conversations SET updated_at = created_at WHERE updated_at IS NULL"))
        await conn.execute(text("ALTER TABLE messages ALTER COLUMN text TYPE TEXT"))
        
        try:
            await conn.execute(text("DROP INDEX IF EXISTS idx_memory_chunks_embedding"))
            await conn.execute(text(
                f"""
                UPDATE memory_chunks
                SET embedding = NULL
                WHERE embedding IS NOT NULL
                  AND vector_dims(embedding) != {MEMORY_EMBEDDING_DIMENSION}
                """
            ))
            await conn.execute(text(
                f"""
                ALTER TABLE memory_chunks
                ALTER COLUMN embedding TYPE vector({MEMORY_EMBEDDING_DIMENSION})
                USING embedding::vector({MEMORY_EMBEDDING_DIMENSION})
                """
            ))
            await conn.execute(text(
                "CREATE INDEX IF NOT EXISTS idx_memory_chunks_embedding "
                "ON memory_chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100)"
            ))
        except Exception as exc:
            import logging
            logging.warning(
                "pgvector setup skipped. Ensure the Postgres container uses "
                "pgvector/pgvector:pg15 and MEMORY_EMBEDDING_DIMENSION matches "
                f"your embedding provider. Error: {exc}"
            )
    yield

app = FastAPI(lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(conversations.router)
app.include_router(livekit.router)
app.include_router(memories.router)
app.include_router(rag_files.router)
