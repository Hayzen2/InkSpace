package dev.inkspace.api.storage;

/**
 * Object storage without vendor details. Except for {@link #checkAvailability()}, methods throw
 * {@link StorageUnavailableException} when storage cannot be used.
 */
public interface ObjectStorageService {
    void put(String key, byte[] data, String contentType);

    /** @throws StorageObjectNotFoundException if nothing is stored under the key */
    byte[] get(String key);

    boolean exists(String key);

    /** Succeeds when the object is already absent. */
    void delete(String key);

    /** Asks the server on every call, with a short timeout. Never throws. */
    StorageAvailability checkAvailability();
}
