from datetime import datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, StrictBool

ReaderMode = Literal['immersive', 'traditional']


class ProgressWrite(BaseModel):
    """The client names a position; percentage and timestamps come from the server."""
    model_config = ConfigDict(extra='forbid')
    chapter_id: UUID
    scene_id: UUID
    mode: ReaderMode
    completed: StrictBool = False


class ProgressOut(BaseModel):
    model_config = ConfigDict(extra='forbid')
    story_id: UUID
    chapter_id: UUID
    scene_id: UUID
    mode: ReaderMode
    percentage: int
    completed: bool
    last_read_at: datetime
