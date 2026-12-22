package dev.inkspace.api.project;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import dev.inkspace.api.storage.ObjectStorageService;

@RestController
@RequestMapping("/api/projects")
public class ProjectController {
    private static final int MAX_BYTES = 25 * 1024 * 1024;
    private static final String PROJECT_CONTENT_TYPE = "application/zip";
    private final ProjectRepository projects;
    private final ObjectStorageService storage;

    public ProjectController(ProjectRepository projects, ObjectStorageService storage) {
        this.projects = projects;
        this.storage = storage;
    }

    public record ProjectView(UUID id, String title, long sizeBytes, Instant updatedAt) {
        static ProjectView from(Project p) {
            return new ProjectView(p.id, p.title, p.sizeBytes, p.updatedAt);
        }
    }

    @GetMapping
    public List<ProjectView> list(JwtAuthenticationToken token) {
        return projects.findByOwnerIdOrderByUpdatedAtDesc(ownerId(token)).stream().map(ProjectView::from).toList();
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ProjectView> create(@RequestParam("title") String title, @RequestPart("file") MultipartFile file,
                                               JwtAuthenticationToken token) throws Exception {
        byte[] data = validateFile(file);
        Project project = new Project(ownerId(token), validateTitle(title));
        storage.put(project.objectKey, data, PROJECT_CONTENT_TYPE);
        project.sizeBytes = data.length;
        return ResponseEntity.status(HttpStatus.CREATED).body(ProjectView.from(projects.save(project)));
    }

    @PutMapping(path = "/{id}", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ProjectView update(@PathVariable UUID id, @RequestParam("title") String title,
                              @RequestPart("file") MultipartFile file, JwtAuthenticationToken token) throws Exception {
        Project project = owned(id, token);
        byte[] data = validateFile(file);
        String validatedTitle = validateTitle(title);
        storage.put(project.objectKey, data, PROJECT_CONTENT_TYPE);
        project.title = validatedTitle;
        project.sizeBytes = data.length;
        // Flush now, so the response has the new update time.
        return ProjectView.from(projects.saveAndFlush(project));
    }

    @GetMapping("/{id}/file")
    public ResponseEntity<byte[]> download(@PathVariable UUID id, JwtAuthenticationToken token) throws Exception {
        Project project = owned(id, token);
        byte[] data = storage.get(project.objectKey);
        return ResponseEntity.ok()
            .contentType(MediaType.parseMediaType(PROJECT_CONTENT_TYPE))
            .header(HttpHeaders.CONTENT_DISPOSITION,
                ContentDisposition.attachment().filename("artwork.inkproj").build().toString())
            .body(data);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable UUID id, JwtAuthenticationToken token) throws Exception {
        Project project = owned(id, token);
        storage.delete(project.objectKey);
        projects.delete(project);
        return ResponseEntity.noContent().build();
    }

    private Project owned(UUID id, JwtAuthenticationToken token) {
        return projects.findByIdAndOwnerId(id, ownerId(token))
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Project not found"));
    }

    private UUID ownerId(JwtAuthenticationToken token) {
        return UUID.fromString(token.getToken().getSubject());
    }

    private String validateTitle(String title) {
        String result = title == null ? "" : title.strip();
        if (result.isEmpty() || result.length() > 120) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Project title must be 1–120 characters");
        }
        return result;
    }

    private byte[] validateFile(MultipartFile file) throws Exception {
        if (file.isEmpty() || file.getSize() > MAX_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "File must be 1 byte–25 MiB");
        }
        byte[] data = file.getBytes();
        if (!isZip(data)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Expected an .inkproj ZIP file");
        }
        return data;
    }

    private static boolean isZip(byte[] data) {
        return data.length >= 4 && data[0] == 'P' && data[1] == 'K' && data[2] == 3 && data[3] == 4;
    }
}
