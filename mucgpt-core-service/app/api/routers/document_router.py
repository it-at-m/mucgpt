from typing import Annotated
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile

from api.api_models import (
    DocumentLibraryEntry,
    DocumentMetadata,
    DocumentReviewDecisions,
    DocumentReviewRevision,
    DocumentReviewTextUpdate,
    PendingDocumentReviewReference,
)
from api.api_models import (
    DocumentReviewSnapshot as DocumentReviewSnapshotModel,
)
from api.exception import reraise_if_database_busy
from core.auth import authenticate_user
from core.auth_models import AuthenticationResult
from core.document_service import (
    DocumentClassificationError,
    DocumentIngestionService,
    DocumentLibraryService,
    DocumentProcessingDisabledError,
    DocumentProcessingError,
    DocumentReviewConflictError,
    DocumentReviewService,
    DocumentReviewUnavailableError,
    DocumentScanError,
    DocumentSizeExceededError,
    DocumentUnavailableError,
    EmptyDocumentExtractionError,
    InvalidDocumentReviewDecisionsError,
    InvalidDocumentTextError,
    InvalidDocumentUploadError,
    LibraryDocument,
)
from core.document_service import (
    PendingDocumentReviewReference as PendingDocumentReviewServiceResult,
)
from core.logtools import getLogger
from database.document_repo import DocumentQuotaExceededError
from parsing.base import ParserResponseError

logger = getLogger()
router = APIRouter(prefix="/v1/documents", tags=["Documents"])


@router.get(
    "",
    response_model=list[DocumentLibraryEntry],
    summary="List the authenticated user's document library",
    description=(
        "Returns metadata and initial excerpts without reading document bodies. "
        "Processing and deleting entries are included because they occupy quota slots; "
        "only ready documents can be attached to chats."
    ),
    responses={500: {"description": "Document library could not be loaded"}},
)
async def list_documents(
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> list[LibraryDocument]:
    try:
        return await DocumentLibraryService().list_documents(user_info)
    except Exception as exc:
        reraise_if_database_busy(exc)
        logger.exception("Document library listing failed")
        raise HTTPException(
            status_code=500, detail="Document library could not be loaded."
        ) from exc


@router.delete(
    "/{document_id}",
    status_code=204,
    summary="Delete an owned document from the library",
    description=(
        "Makes the document unavailable before deleting its extracted text. "
        "Its quota slot is released only after cleanup succeeds. Failed cleanup "
        "can be retried; actively processing uploads cannot be deleted."
    ),
    responses={
        404: {"description": "Document unavailable"},
        409: {"description": "Document busy or still processing"},
        503: {"description": "Document deletion timed out; retry deletion"},
        500: {"description": "Document cleanup failed; deletion can be retried"},
    },
)
async def delete_document(
    document_id: UUID,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> None:
    try:
        await DocumentLibraryService().delete_document(user_info, str(document_id))
    except DocumentUnavailableError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except DocumentProcessingError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except Exception as exc:
        reraise_if_database_busy(exc)
        logger.exception("Document library deletion failed")
        raise HTTPException(
            status_code=500, detail="Document could not be deleted. Retry deletion."
        ) from exc


@router.post(
    "",
    status_code=202,
    response_model=PendingDocumentReviewReference,
    summary="Upload a document to the authenticated user's library",
    description=(
        "Requires source confidentiality and personal-data IDs for every configured "
        "dimension before parser dispatch. Extracts and stores document text in a private review draft. Uploads remain "
        "unavailable to chats until the owner reviews and confirms the exact text. "
        "Original files are not retained. Processing, pending-review, ready, and "
        "deleting documents count toward the ten-document limit."
    ),
    responses={
        400: {"description": "Invalid upload or parser rejected the document"},
        409: {"description": "Document library limit reached"},
        202: {
            "model": PendingDocumentReviewReference,
            "description": "Upload is stored but requires document review",
        },
        413: {"description": "Upload or extracted text exceeds its byte limit"},
        415: {"description": "Parser does not support the document format"},
        422: {
            "description": "Missing file, missing or disallowed source classification, invalid extraction, or no usable text"
        },
        500: {"description": "Document storage or ingestion failed"},
        502: {"description": "Parser service returned an error"},
        503: {"description": "Document processing disabled or guardrail scan failed"},
        504: {"description": "Parser service timed out"},
    },
)
async def upload_document(
    file: Annotated[UploadFile, File(description="Document to extract and store")],
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
    source_confidentiality_level_id: Annotated[
        str | None,
        Form(description="Original confidentiality level ID when configured."),
    ] = None,
    source_personal_data_level_id: Annotated[
        str | None,
        Form(description="Original personal-data level ID when configured."),
    ] = None,
) -> PendingDocumentReviewReference:
    # FastAPI owns the multipart upload's lifetime. Ingestion bounds actual file
    # reads before parsing; these limits do not bound HTTP multipart spooling.
    try:
        result = await DocumentIngestionService().ingest_document(
            user_info,
            file,
            source_confidentiality_level_id=source_confidentiality_level_id,
            source_personal_data_level_id=source_personal_data_level_id,
        )
        if not isinstance(result, PendingDocumentReviewServiceResult):
            raise DocumentProcessingError("Upload did not enter pending review")
        return PendingDocumentReviewReference.model_validate(
            result, from_attributes=True
        )
    except DocumentReviewUnavailableError as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    except DocumentScanError as exc:
        raise HTTPException(503, detail=str(exc)) from exc
    except DocumentClassificationError as exc:
        raise HTTPException(422, detail=str(exc)) from exc
    except InvalidDocumentUploadError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except DocumentQuotaExceededError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except DocumentSizeExceededError as exc:
        raise HTTPException(status_code=413, detail=str(exc)) from exc
    except EmptyDocumentExtractionError as exc:
        raise HTTPException(
            status_code=422, detail="Document extraction returned no usable text."
        ) from exc
    except InvalidDocumentTextError as exc:
        raise HTTPException(
            status_code=422, detail="Document extraction returned invalid text."
        ) from exc
    except DocumentProcessingDisabledError as exc:
        raise HTTPException(
            status_code=503, detail="Document processing is not enabled."
        ) from exc
    except ParserResponseError as exc:
        # The message may name upstream details; the response stays generic.
        logger.error(
            "Document parser service returned an unusable response: %s",
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=502, detail="Parser service returned an error."
        ) from exc
    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=504, detail="Parser service timed out."
        ) from exc
    except httpx.HTTPStatusError as exc:
        # Only document-rejection statuses are client errors. Upstream auth,
        # routing, capacity, and server failures are parser integration errors.
        rejection_details = {
            400: "Parser rejected the document.",
            413: "Document exceeds the parser service byte limit.",
            415: "Parser does not support the document format.",
            422: "Parser could not extract the document.",
        }
        status_code = exc.response.status_code
        if status_code in rejection_details:
            raise HTTPException(
                status_code=status_code, detail=rejection_details[status_code]
            ) from exc
        logger.exception("Document parser service returned an HTTP error")
        raise HTTPException(
            status_code=502, detail="Parser service returned an error."
        ) from exc
    except httpx.RequestError as exc:
        logger.exception("Document parser service request failed")
        raise HTTPException(
            status_code=502, detail="Parser service returned an error."
        ) from exc
    except Exception as exc:
        reraise_if_database_busy(exc)
        # Compensation belongs to ingestion. Do not expose internal exceptions,
        # parser payloads, stored text, namespaces, or credentials to the caller.
        logger.exception("Document ingestion failed")
        raise HTTPException(
            status_code=500, detail="Document could not be stored."
        ) from exc


@router.post(
    "/{document_id}/review",
    response_model=DocumentReviewSnapshotModel,
    summary="Start or resume an owner-only document review",
    responses={
        404: {"description": "Document unavailable"},
        409: {"description": "Document busy or changed"},
        503: {"description": "Sensitive-content scanning unavailable"},
    },
)
async def start_document_review(
    document_id: UUID,
    response: Response,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> DocumentReviewSnapshotModel:
    try:
        response.headers["Cache-Control"] = "no-store"
        result = await DocumentReviewService().start_or_resume(
            user_info, str(document_id)
        )
        return DocumentReviewSnapshotModel.model_validate(result, from_attributes=True)
    except DocumentUnavailableError as exc:
        raise HTTPException(404, detail=str(exc)) from exc
    except (DocumentProcessingError, DocumentReviewConflictError) as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    except DocumentReviewUnavailableError as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    except DocumentScanError as exc:
        raise HTTPException(503, detail=str(exc)) from exc
    except Exception as exc:
        reraise_if_database_busy(exc)
        logger.exception("Document review could not be started")
        raise HTTPException(
            500, detail="Document review could not be started."
        ) from exc


@router.get(
    "/{document_id}/review",
    response_model=DocumentReviewSnapshotModel,
    summary="Retrieve the authenticated owner's pending review text",
)
async def get_document_review(
    document_id: UUID,
    response: Response,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> DocumentReviewSnapshotModel:
    try:
        response.headers["Cache-Control"] = "no-store"
        result = await DocumentReviewService().get_review(user_info, str(document_id))
        return DocumentReviewSnapshotModel.model_validate(result, from_attributes=True)
    except DocumentUnavailableError as exc:
        raise HTTPException(404, detail=str(exc)) from exc
    except (DocumentProcessingError, DocumentReviewConflictError) as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    except DocumentReviewUnavailableError as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    except Exception as exc:
        reraise_if_database_busy(exc)
        logger.exception("Document review could not be loaded")
        raise HTTPException(500, detail="Document review could not be loaded.") from exc


@router.post(
    "/{document_id}/review/decisions",
    response_model=DocumentReviewSnapshotModel,
    summary="Apply accept/redact decisions to current sensitive-content occurrences",
)
async def submit_document_review_decisions(
    document_id: UUID,
    decisions: DocumentReviewDecisions,
    response: Response,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> DocumentReviewSnapshotModel:
    try:
        response.headers["Cache-Control"] = "no-store"
        result = await DocumentReviewService().submit_decisions(
            user_info,
            str(document_id),
            decisions.revision,
            [item.model_dump() for item in decisions.decisions],
        )
        return DocumentReviewSnapshotModel.model_validate(result, from_attributes=True)
    except DocumentUnavailableError as exc:
        raise HTTPException(404, detail=str(exc)) from exc
    except (DocumentProcessingError, DocumentReviewConflictError) as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    except DocumentSizeExceededError as exc:
        raise HTTPException(413, detail=str(exc)) from exc
    except InvalidDocumentReviewDecisionsError as exc:
        raise HTTPException(422, detail=str(exc)) from exc
    except DocumentReviewUnavailableError as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    except DocumentScanError as exc:
        raise HTTPException(503, detail=str(exc)) from exc
    except Exception as exc:
        reraise_if_database_busy(exc)
        logger.exception("Document review decisions could not be applied")
        raise HTTPException(500, detail="Document review could not be saved.") from exc


@router.put(
    "/{document_id}/review/text",
    response_model=DocumentReviewSnapshotModel,
    summary="Save an edited plain-text review revision and rerun guardrails",
    responses={
        404: {"description": "Document unavailable"},
        409: {"description": "Document busy or revision changed"},
        413: {"description": "Extracted text exceeds its byte limit"},
        422: {"description": "Text is empty or invalid"},
        503: {"description": "A document guardrail scan failed"},
    },
)
async def save_document_review_text(
    document_id: UUID,
    update: DocumentReviewTextUpdate,
    response: Response,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> DocumentReviewSnapshotModel:
    try:
        response.headers["Cache-Control"] = "no-store"
        result = await DocumentReviewService().save_text(
            user_info, str(document_id), update.revision, update.text
        )
        return DocumentReviewSnapshotModel.model_validate(result, from_attributes=True)
    except DocumentUnavailableError as exc:
        raise HTTPException(404, detail=str(exc)) from exc
    except (DocumentProcessingError, DocumentReviewConflictError) as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    except DocumentSizeExceededError as exc:
        raise HTTPException(413, detail=str(exc)) from exc
    except (EmptyDocumentExtractionError, InvalidDocumentTextError) as exc:
        raise HTTPException(422, detail="Edited text is empty or invalid.") from exc
    except DocumentReviewUnavailableError as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    except DocumentScanError as exc:
        raise HTTPException(503, detail=str(exc)) from exc
    except Exception as exc:
        reraise_if_database_busy(exc)
        logger.exception("Document review text could not be saved")
        raise HTTPException(500, detail="Document review could not be saved.") from exc


@router.post(
    "/{document_id}/review/confirm",
    response_model=DocumentMetadata,
    summary="Publish the exact reviewed document revision",
)
async def confirm_document_review(
    document_id: UUID,
    confirmation: DocumentReviewRevision,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> DocumentMetadata:
    try:
        result = await DocumentReviewService().confirm(
            user_info,
            str(document_id),
            confirmation.revision,
            source_confidentiality_level_id=confirmation.source_confidentiality_level_id,
            source_personal_data_level_id=confirmation.source_personal_data_level_id,
            confidentiality_level_id=confirmation.confidentiality_level_id,
            personal_data_level_id=confirmation.personal_data_level_id,
        )
        return DocumentMetadata.model_validate(result, from_attributes=True)
    except DocumentUnavailableError as exc:
        raise HTTPException(404, detail=str(exc)) from exc
    except (DocumentProcessingError, DocumentReviewConflictError) as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    except InvalidDocumentReviewDecisionsError as exc:
        raise HTTPException(422, detail=str(exc)) from exc
    except DocumentClassificationError as exc:
        raise HTTPException(422, detail=str(exc)) from exc
    except DocumentReviewUnavailableError as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    except Exception as exc:
        reraise_if_database_busy(exc)
        logger.exception("Document review could not be confirmed")
        raise HTTPException(500, detail="Document could not be published.") from exc


@router.delete(
    "/{document_id}/review",
    status_code=204,
    summary="Cancel a pending review or discard a new pending upload",
)
async def cancel_document_review(
    document_id: UUID,
    user_info: Annotated[AuthenticationResult, Depends(authenticate_user)],
) -> None:
    try:
        await DocumentReviewService().cancel(user_info, str(document_id))
    except DocumentUnavailableError as exc:
        raise HTTPException(404, detail=str(exc)) from exc
    except (DocumentProcessingError, DocumentReviewConflictError) as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    except DocumentReviewUnavailableError as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    except Exception as exc:
        reraise_if_database_busy(exc)
        logger.exception("Document review could not be cancelled")
        raise HTTPException(
            500, detail="Document review could not be cancelled."
        ) from exc
