package dev.inkspace.api.storage;

public class StorageObjectNotFoundException extends RuntimeException {
    public StorageObjectNotFoundException(String key) {
        super("No stored object for key " + key);
    }
}
