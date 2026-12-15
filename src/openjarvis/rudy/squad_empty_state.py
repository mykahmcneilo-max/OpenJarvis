from pydantic import BaseModel

class EmptyState(BaseModel):
    message: str = "No data available"
