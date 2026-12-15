"""DeepForge backend — FastAPI application."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api import routes, ws
from app.build.runner import ensure_template
from app.config import get_settings
from app.store.db import init_db

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
                    datefmt="%H:%M:%S")
logger = logging.getLogger("deepforge")


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    # Install the React toolchain in the background on first start.
    task = asyncio.create_task(ensure_template())
    logger.info("DeepForge %s ready", __version__)
    yield
    task.cancel()


def create_app() -> FastAPI:
    s = get_settings()
    app = FastAPI(title="DeepForge API", version=__version__, lifespan=lifespan,
                  docs_url="/docs" if s.debug else None, redoc_url=None)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origin_list,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )
    app.include_router(routes.api)
    app.include_router(routes.protected)
    app.include_router(routes.preview)
    app.include_router(ws.router)
    return app


app = create_app()
