package com.example.collabodraw.controller;

import com.example.collabodraw.exception.UserAlreadyExistsException;
import com.example.collabodraw.model.dto.UserRegistrationDto;
import com.example.collabodraw.model.entity.User;
import com.example.collabodraw.model.entity.UserSettings;
import com.example.collabodraw.repository.UserSettingsRepository;
import com.example.collabodraw.service.DatabaseHealthService;
import com.example.collabodraw.service.UserService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * JSON auth/config endpoints for the standalone SPA frontend.
 *
 * Form login itself is still handled by Spring Security's formLogin filter at POST /login
 * (see SecurityConfig) and Google OAuth2 at /oauth2/authorization/google. This controller
 * exposes the current user/session, CSRF token, OAuth/database flags, and JSON registration
 * so the SPA can work fully cross-origin.
 */
@RestController
@RequestMapping("/api/auth")
public class AuthApiController {

    private final UserService userService;
    private final UserSettingsRepository userSettingsRepository;
    private final DatabaseHealthService databaseHealthService;

    @Value("${app.oauth.google.enabled:true}")
    private boolean googleOAuthEnabled;

    public AuthApiController(UserService userService,
                             UserSettingsRepository userSettingsRepository,
                             DatabaseHealthService databaseHealthService) {
        this.userService = userService;
        this.userSettingsRepository = userSettingsRepository;
        this.databaseHealthService = databaseHealthService;
    }

    @GetMapping({"/me", "/config"})
    public ResponseEntity<Map<String, Object>> me(Authentication authentication, CsrfToken csrfToken) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("success", true);

        User user = null;
        if (authentication != null && authentication.isAuthenticated()
                && !"anonymousUser".equals(authentication.getName())) {
            try {
                user = userService.findByUsername(authentication.getName());
            } catch (Exception ignored) {
                // Database down - keep public config response usable for the auth page.
            }
        }

        boolean authenticated = user != null;
        body.put("authenticated", authenticated);

        if (user != null) {
            Map<String, Object> userMap = new LinkedHashMap<>();
            userMap.put("userId", user.getUserId());
            userMap.put("username", user.getUsername());
            userMap.put("email", user.getEmail());
            userMap.put("initials", initials(user.getUsername()));
            body.put("user", userMap);
        } else {
            body.put("user", null);
        }
        body.put("username", authentication != null && authentication.isAuthenticated()
                && !"anonymousUser".equals(authentication.getName()) ? authentication.getName() : null);

        String theme = "system";
        if (user != null) {
            try {
                UserSettings settings = userSettingsRepository.findByUserId(user.getUserId());
                if (settings != null && settings.getTheme() != null && !settings.getTheme().isBlank()) {
                    theme = settings.getTheme();
                }
            } catch (Exception ignored) {
            }
        }
        body.put("theme", theme);

        boolean databaseAvailable;
        try {
            databaseAvailable = databaseHealthService.refresh();
        } catch (Exception e) {
            databaseAvailable = false;
        }
        body.put("databaseAvailable", databaseAvailable);
        body.put("databaseMessage", databaseHealthService.getLastStatusMessage());
        body.put("databaseReason", databaseHealthService.getLastFailureReason());
        body.put("googleOAuthEnabled", googleOAuthEnabled);

        if (csrfToken != null) {
            body.put("csrfToken", csrfToken.getToken());
            body.put("csrfHeader", csrfToken.getHeaderName());
            body.put("csrfParameter", csrfToken.getParameterName());
        }
        return ResponseEntity.ok(body);
    }

    @PostMapping("/register")
    public ResponseEntity<Map<String, Object>> register(@RequestBody(required = false) UserRegistrationDto dto) {
        Map<String, Object> body = new LinkedHashMap<>();
        if (dto == null) {
            body.put("success", false);
            body.put("message", "Registration details are required.");
            return ResponseEntity.badRequest().body(body);
        }
        String username = dto.getUsername() == null ? "" : dto.getUsername().trim();
        String email = dto.getEmail() == null ? "" : dto.getEmail().trim();
        String password = dto.getPassword() == null ? "" : dto.getPassword();

        String validationError = null;
        if (username.isEmpty()) {
            validationError = "Username is required";
        } else if (username.length() < 3 || username.length() > 50) {
            validationError = "Username must be between 3 and 50 characters";
        } else if (email.isEmpty() || !email.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) {
            validationError = "Email should be valid";
        } else if (password.isEmpty()) {
            validationError = "Password is required";
        } else if (password.length() < 6) {
            validationError = "Password must be at least 6 characters";
        }
        if (validationError != null) {
            body.put("success", false);
            body.put("message", validationError);
            return ResponseEntity.badRequest().body(body);
        }

        try {
            dto.setUsername(username);
            dto.setEmail(email);
            userService.registerUser(dto);
            body.put("success", true);
            body.put("message", "Registration successful! Please log in.");
            return ResponseEntity.ok(body);
        } catch (UserAlreadyExistsException e) {
            body.put("success", false);
            body.put("message", e.getMessage());
            return ResponseEntity.status(HttpStatus.CONFLICT).body(body);
        } catch (Exception e) {
            body.put("success", false);
            body.put("message", "Registration failed. Please try again.");
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(body);
        }
    }

    @GetMapping("/csrf")
    public ResponseEntity<Map<String, Object>> csrf(CsrfToken csrfToken) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("success", true);
        if (csrfToken != null) {
            body.put("token", csrfToken.getToken());
            body.put("header", csrfToken.getHeaderName());
            body.put("parameter", csrfToken.getParameterName());
        }
        return ResponseEntity.ok(body);
    }

    private String initials(String username) {
        if (username == null || username.isBlank()) return "U";
        String trimmed = username.trim();
        return trimmed.substring(0, Math.min(2, trimmed.length())).toUpperCase();
    }
}
