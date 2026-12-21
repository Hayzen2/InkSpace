package dev.inkspace.api.storage;

/** Result of a live storage probe. Only {@link #AVAILABLE} means storage can serve requests now. */
public enum StorageAvailability {
    /** Reachable, and the configured bucket exists. */
    AVAILABLE,
    /** Unreachable, timed out, or rejected the credentials. */
    UNAVAILABLE,
    /** Reachable, but the bucket is missing; re-initialization has been scheduled. */
    NOT_INITIALIZED
}
