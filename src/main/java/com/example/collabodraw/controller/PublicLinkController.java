package com.example.collabodraw.controller;

import com.example.collabodraw.repository.BoardRepository.PublicLink;
import com.example.collabodraw.service.PublicBoardStreams;
import com.example.collabodraw.service.PublicLinkService;
import com.example.collabodraw.service.UserService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Controller
@RequiredArgsConstructor
public class PublicLinkController {
    private final PublicLinkService links;
    private final PublicBoardStreams streams;
    private final UserService users;

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<String> linkError(ResponseStatusException error) {
        if (error.getStatusCode() == HttpStatus.NOT_FOUND) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).contentType(MediaType.TEXT_PLAIN)
                    .body("This link is no longer active.");
        }
        return ResponseEntity.status(error.getStatusCode()).build();
    }

    @ExceptionHandler({MethodArgumentNotValidException.class, HttpMessageNotReadableException.class,
            MethodArgumentTypeMismatchException.class})
    public ResponseEntity<Void> invalidRequest() {
        return ResponseEntity.badRequest().build();
    }

    private Long userId(Authentication auth) {
        var user = auth == null ? null : users.findByUsername(auth.getName());
        if (user == null) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        return user.getUserId();
    }

    @GetMapping("/api/boards/{id}/public-link")
    @ResponseBody
    public PublicLink get(@PathVariable Long id, Authentication auth) {
        return links.get(id, userId(auth));
    }

    public record LinkRequest(@NotNull Boolean enabled, String slug, boolean generate) {}

    @PutMapping("/api/boards/{id}/public-link")
    @ResponseBody
    public PublicLink update(@PathVariable Long id, Authentication auth, @Valid @RequestBody LinkRequest request) {
        return links.update(id, userId(auth), request.enabled(), request.slug(), request.generate());
    }

    @GetMapping("/view/{slug}")
    public String view(@PathVariable String slug) {
        links.resolve(slug);
        return "public-board";
    }

    @GetMapping(value = "/view/{slug}/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter events(@PathVariable String slug) {
        return streams.subscribe(slug);
    }
}
