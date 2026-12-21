package dev.inkspace.api.storage;

/**
 * Vendor-neutral object storage port. Keys are opaque; the storage layer knows nothing about projects or owners.
 * Every method throws only unchecked exceptions: {@link StorageUnavailableException} for connectivity, timeout,
 * credential or bucket failures (503) and {@link StorageObjectNotFoundException} for a missing key (404).
 * Implementations live in sub-packages (for example {@code storage.minio}); feature code depends on this type only.
 */
public interface ObjectStorageService {
    void put(String key, byte[] data, String contentType);

    /** @throws StorageObjectNotFoundException if nothing is stored under the key */
    byte[] get(String key);

    boolean exists(String key);

    /** Succeeds when the object is already absent. */
    void delete(String key);

    /** A live, time-bounded probe on every call (no cached result). Never throws. */
    StorageAvailability checkAvailability();
}
