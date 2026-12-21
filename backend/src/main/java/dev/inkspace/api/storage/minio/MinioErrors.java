package dev.inkspace.api.storage.minio;

import io.minio.errors.ErrorResponseException;

/** Classifies MinIO failures without exposing endpoints, credentials or bucket names. */
final class MinioErrors {
    private MinioErrors() {}

    /** The S3 error code, or null when the failure was not an S3 error response. */
    static String s3Code(Throwable error) {
        return error instanceof ErrorResponseException response && response.errorResponse() != null
            ? response.errorResponse().code() : null;
    }

    /** A short, safe description for logs: an S3 code or the exception type of the root cause. */
    static String category(Throwable error) {
        String code = s3Code(error);
        if (code != null) return "S3 error " + code;
        Throwable root = error;
        while (root.getCause() != null && root.getCause() != root) root = root.getCause();
        return root.getClass().getSimpleName();
    }
}
