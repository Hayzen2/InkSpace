package dev.inkspace.api.storage;

public enum StorageAvailability {
    /** Reachable, and the configured bucket exists. */
    AVAILABLE,
    /** Unreachable, timed out, or rejected the credentials. */
    UNAVAILABLE,
    /** Reachable, but the bucket is missing. It is being created again. */
    NOT_INITIALIZED
}
