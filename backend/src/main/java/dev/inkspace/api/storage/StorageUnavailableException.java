package dev.inkspace.api.storage;

/** Connection failure, timeout, bad credentials or a missing bucket. The message is only for logs. */
public class StorageUnavailableException extends RuntimeException {
    public StorageUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}
