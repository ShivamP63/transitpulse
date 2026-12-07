from pydantic import BaseModel, Field
from typing import Optional, List

class FeedStatus(BaseModel):
    feed: str
    url: str
    fetched_at: str
    source_timestamp: Optional[str] = None
    http_status: Optional[int] = None
    entity_count: int = 0
    stale: bool = False
    error: Optional[str] = None

class Vehicle(BaseModel):
    id: str
    route_id: Optional[str] = None
    route_label: Optional[str] = None
    direction_id: Optional[str] = None
    direction_label: Optional[str] = None
    latitude: float
    longitude: float
    timestamp: Optional[str] = None
    stale: bool = False

class Arrival(BaseModel):
    stop_id: str
    route_id: Optional[str] = None
    route_label: Optional[str] = None
    direction_id: Optional[str] = None
    trip_id: Optional[str] = None
    scheduled_time: Optional[str] = None
    predicted_time: Optional[str] = None
    minutes_remaining: Optional[int] = None
    signed_difference_minutes: Optional[int] = None
    status: str = "unavailable"
    stale: bool = False

class Alert(BaseModel):
    id: str
    header: str
    description: Optional[str] = None
    active_period_start: Optional[str] = None
    active_period_end: Optional[str] = None
    route_ids: List[str] = Field(default_factory=list)
