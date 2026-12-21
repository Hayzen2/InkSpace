package dev.inkspace.api.storage;

/**
 * Storage cannot serve the request now: connection failure, timeout, bad credentials or a missing bucket.
 * Mapped to 503 {@code STORAGE_UNAVAILABLE}. The message is for logs only and never reaches a response.
 */
public class StorageUnavailableException extends RuntimeException {
    public StorageUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}
