package dev.inkspace.api.project;

import java.time.Instant;
import java.util.UUID;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

@Entity
@Table(name = "projects")
public class Project {
    @Id
    public UUID id;
    @Column(name = "owner_id", nullable = false)
    public UUID ownerId;
    @Column(nullable = false, length = 120)
    public String title;
    @Column(name = "object_key", nullable = false, length = 300)
    public String objectKey;
    @Column(name = "size_bytes", nullable = false)
    public long sizeBytes;
    @Column(name = "created_at", nullable = false)
    public Instant createdAt;
    @Column(name = "updated_at", nullable = false)
    public Instant updatedAt;

    protected Project() {}

    public Project(UUID ownerId, String title) {
        this.id = UUID.randomUUID();
        this.ownerId = ownerId;
        this.title = title;
        this.objectKey = ownerId + "/" + id + ".inkproj";
    }

    @PrePersist
    public void onCreate() {
        createdAt = Instant.now();
        updatedAt = createdAt;
    }

    @PreUpdate
    public void onUpdate() {
        updatedAt = Instant.now();
    }
}
