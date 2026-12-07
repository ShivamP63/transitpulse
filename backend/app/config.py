from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    vehicles_url: str = "https://bustime.ttc.ca/gtfsrt/vehicles"
    trips_url: str = "https://bustime.ttc.ca/gtfsrt/trips"
    alerts_url: str = "https://bustime.ttc.ca/gtfsrt/alerts"
    static_gtfs_url: str = "https://open.toronto.ca/dataset/surface-routes-and-schedules-for-bustime/"
    feed_timeout_seconds: float = 15.0
    stale_after_seconds: int = 120
    model_config = SettingsConfigDict(env_prefix="TTC_", env_file=".env")

settings = Settings()
