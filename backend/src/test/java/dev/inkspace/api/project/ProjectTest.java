package dev.inkspace.api.project;

import static org.junit.jupiter.api.Assertions.assertTrue;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class ProjectTest {
    @Test
    void objectKeyIsNamespacedByOwner() {
        UUID ownerId = UUID.randomUUID();
        Project project = new Project(ownerId, "Testing");
        assertTrue(project.objectKey.startsWith(ownerId + "/"));
        assertTrue(project.objectKey.endsWith(project.id + ".inkproj"));
    }
}
