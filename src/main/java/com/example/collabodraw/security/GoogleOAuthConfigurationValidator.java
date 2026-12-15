package com.example.collabodraw.security;

import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

@Component
@Profile("aiven")
public class GoogleOAuthConfigurationValidator {

    private final Environment environment;

    @Value("${app.oauth.google.enabled:true}")
    private boolean googleOAuthEnabled;

    public GoogleOAuthConfigurationValidator(Environment environment) {
        this.environment = environment;
    }

    @PostConstruct
    public void validateGoogleOAuthCredentials() {
        if (!googleOAuthEnabled) {
            return;
        }

        String clientId = environment.getProperty("GOOGLE_CLIENT_ID");
        String clientSecret = environment.getProperty("GOOGLE_CLIENT_SECRET");

        if (clientId == null || clientId.isBlank()
                || clientSecret == null || clientSecret.isBlank()) {
            throw new IllegalStateException(
                "Google OAuth is enabled, but GOOGLE_CLIENT_ID and/or "
                + "GOOGLE_CLIENT_SECRET are missing. Set both environment "
                + "variables, or set app.oauth.google.enabled=false."
            );
        }
    }
}