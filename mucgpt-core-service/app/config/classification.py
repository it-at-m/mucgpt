from typing import Literal

DataClassification = Literal["public", "internal", "confidential"]
DEFAULT_DATA_CLASSIFICATION: DataClassification = "public"
