"""Reading photos (Day 13): receipts with OCR and the brain, meals with a vision model."""

from hub.readers.meals import MealReader
from hub.readers.model import JsonModel, ReaderUnavailable
from hub.readers.nutrition import FoodTable
from hub.readers.ocr import OcrProcess
from hub.readers.receipts import ReceiptReader

__all__ = [
    "FoodTable",
    "JsonModel",
    "MealReader",
    "OcrProcess",
    "ReaderUnavailable",
    "ReceiptReader",
]
