package dev.inkspace.api.storage.minio;

import io.minio.BucketExistsArgs;
import io.minio.GetObjectArgs;
import io.minio.GetObjectResponse;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import io.minio.RemoveObjectArgs;
import io.minio.StatObjectArgs;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;
import dev.inkspace.api.config.AppProperties;
import dev.inkspace.api.storage.ObjectStorageService;
import dev.inkspace.api.storage.StorageAvailability;
import dev.inkspace.api.storage.StorageObjectNotFoundException;
import dev.inkspace.api.storage.StorageUnavailableException;

/** {@link ObjectStorageService} on an S3-compatible server through the MinIO SDK. */
@Service
public class MinioObjectStorageService implements ObjectStorageService {
    private final MinioClient operations;
    private final MinioClient probe;
    private final StorageInitializer initializer;
    private final String bucket;

    public MinioObjectStorageService(@Qualifier("storageOperationsClient") MinioClient operations,
                                     @Qualifier("storageProbeClient") MinioClient probe,
                                     StorageInitializer initializer, AppProperties properties) {
        this.operations = operations;
        this.probe = probe;
        this.initializer = initializer;
        this.bucket = properties.storage().bucket();
    }

    @Override
    public void put(String key, byte[] data, String contentType) {
        initializer.ensureInitialized();
        try {
            operations.putObject(PutObjectArgs.builder().bucket(bucket).object(key)
                .data(data, data.length).contentType(contentType).build());
        } catch (Exception e) {
            throw unavailable("put", e);
        }
    }

    @Override
    public byte[] get(String key) {
        initializer.ensureInitialized();
        try (GetObjectResponse input = operations.getObject(GetObjectArgs.builder().bucket(bucket).object(key).build())) {
            return input.readAllBytes();
        } catch (Exception e) {
            if ("NoSuchKey".equals(MinioErrors.s3Code(e))) throw new StorageObjectNotFoundException(key);
            throw unavailable("get", e);
        }
    }

    @Override
    public boolean exists(String key) {
        initializer.ensureInitialized();
        try {
            operations.statObject(StatObjectArgs.builder().bucket(bucket).object(key).build());
            return true;
        } catch (Exception e) {
            if ("NoSuchKey".equals(MinioErrors.s3Code(e))) return false;
            throw unavailable("exists", e);
        }
    }

    @Override
    public void delete(String key) {
        initializer.ensureInitialized();
        try {
            operations.removeObject(RemoveObjectArgs.builder().bucket(bucket).object(key).build());
        } catch (Exception e) {
            throw unavailable("delete", e);
        }
    }

    @Override
    public StorageAvailability checkAvailability() {
        try {
            if (probe.bucketExists(BucketExistsArgs.builder().bucket(bucket).build())) {
                return StorageAvailability.AVAILABLE;
            }
            initializer.requestInitialization();
            return StorageAvailability.NOT_INITIALIZED;
        } catch (Exception e) {
            return StorageAvailability.UNAVAILABLE;
        }
    }

    /** Message carries the operation and failure category only: no endpoint, bucket, key or credential. */
    private StorageUnavailableException unavailable(String operation, Exception e) {
        if ("NoSuchBucket".equals(MinioErrors.s3Code(e))) initializer.requestInitialization();
        return new StorageUnavailableException("Storage " + operation + " failed: " + MinioErrors.category(e), e);
    }
}
