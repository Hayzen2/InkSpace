package dev.inkspace.api.storage;

/** No object is stored under the requested key. Mapped to 404 {@code NOT_FOUND}. */
public class StorageObjectNotFoundException extends RuntimeException {
    public StorageObjectNotFoundException(String key) {
        super("No stored object for key " + key);
    }
}
