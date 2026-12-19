package dev.inkspace.api.storage;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import io.minio.BucketExistsArgs;
import io.minio.GetObjectArgs;
import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import io.minio.RemoveObjectArgs;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.stereotype.Service;

@Service
public class ObjectStorageService {
    private final MinioClient minio;
    private final String bucket;

    public ObjectStorageService(MinioClient minio, @Value("${app.minio.bucket}") String bucket) {
        this.minio = minio;
        this.bucket = bucket;
    }

    // Ensure the bucket exists, creating it if necessary
    public void ensureBucket() throws Exception {
        if (!minio.bucketExists(BucketExistsArgs.builder().bucket(bucket).build())) {
            minio.makeBucket(MakeBucketArgs.builder().bucket(bucket).build());
        }
    }

    public void put(String key, byte[] data) throws Exception {
        minio.putObject(PutObjectArgs.builder().bucket(bucket).object(key)
            .stream(new ByteArrayInputStream(data), data.length, -1)
            .contentType("application/zip").build());
    }

    public byte[] get(String key) throws Exception {
        try (InputStream input = minio.getObject(GetObjectArgs.builder().bucket(bucket).object(key).build())) {
            return input.readAllBytes();
        }
    }

    public void delete(String key) throws Exception {
        minio.removeObject(RemoveObjectArgs.builder().bucket(bucket).object(key).build());
    }
}

@Configuration
class StorageConfiguration {
    @Bean
    MinioClient minioClient(@Value("${app.minio.url}") String url,
                            @Value("${app.minio.access-key}") String access,
                            @Value("${app.minio.secret-key}") String secret) {
        return MinioClient.builder().endpoint(url).credentials(access, secret).build();
    }

    @Bean
    ApplicationRunner createBucketOnStartup(ObjectStorageService storage) {
        return arguments -> {
            for (int retry = 0; retry < 20; retry++) {
                try {
                    storage.ensureBucket();
                    return;
                } catch (Exception ex) {
                    if (retry == 19) throw ex;
                    Thread.sleep(2000);
                }
            }
        };
    }
}
