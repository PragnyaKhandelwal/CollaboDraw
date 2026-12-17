package com.example.collabodraw.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.AuthenticationServiceException;
import org.springframework.security.config.annotation.authentication.configuration.AuthenticationConfiguration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

@Configuration
@EnableWebSecurity
public class SecurityConfig {

    private static final Logger log = LoggerFactory.getLogger(SecurityConfig.class);
    private static final String DEFAULT_REMEMBER_ME_KEY = "collabodraw-dev-only-change-me";
    private static final ObjectMapper JSON = new ObjectMapper();

    private final PreventLoginSwitchFilter preventLoginSwitchFilter;
    private final RateLimitFilter rateLimitFilter;

    @Value("${app.cors.allowed-origins:http://localhost:8080,http://localhost:3000,http://localhost:5173,http://127.0.0.1:8080,http://127.0.0.1:3000,http://127.0.0.1:5173,https://*.vercel.app}")
    private String allowedOriginsProperty;

    @Value("${app.frontend-url:}")
    private String frontendUrl;

    @Value("${app.session.cookie.same-site:${SESSION_COOKIE_SAME_SITE:lax}}")
    private String sessionCookieSameSite;

    @Value("${app.session.cookie.secure:${SESSION_COOKIE_SECURE:false}}")
    private boolean sessionCookieSecure;

    @Value("${app.remember-me.key:" + DEFAULT_REMEMBER_ME_KEY + "}")
    private String rememberMeKey;

    @Value("${app.oauth.google.enabled:true}")
    private boolean googleOAuthEnabled;


    public SecurityConfig(PreventLoginSwitchFilter preventLoginSwitchFilter,RateLimitFilter rateLimitFilter) {
    this.preventLoginSwitchFilter = preventLoginSwitchFilter;
    this.rateLimitFilter = rateLimitFilter;
}

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public AuthenticationManager authenticationManager(AuthenticationConfiguration config) throws Exception {
        return config.getAuthenticationManager();
    }

    /**
     * True when the caller is the standalone SPA (fetch/XHR) rather than a browser form post
     * from the legacy Thymeleaf pages. The SPA sends Accept: application/json on auth calls.
     */
    public static boolean wantsJson(HttpServletRequest request) {
        String accept = request.getHeader("Accept");
        if (accept != null && accept.contains("application/json")) {
            return true;
        }
        String requestedWith = request.getHeader("X-Requested-With");
        return "XMLHttpRequest".equalsIgnoreCase(requestedWith);
    }

    private String frontendTarget(String path) {
        if (frontendUrl == null || frontendUrl.isBlank()) {
            return path;
        }
        String base = frontendUrl.trim();
        while (base.endsWith("/")) {
            base = base.substring(0, base.length() - 1);
        }
        return base + path;
    }

    private void writeJson(HttpServletResponse response, HttpStatus status, Map<String, Object> body) throws java.io.IOException {
        response.setStatus(status.value());
        response.setContentType("application/json");
        response.setCharacterEncoding("UTF-8");
        JSON.writeValue(response.getWriter(), body);
    }

    @Bean
    public org.springframework.boot.web.servlet.FilterRegistrationBean<RateLimitFilter> rateLimitFilterRegistration(RateLimitFilter filter) {
        org.springframework.boot.web.servlet.FilterRegistrationBean<RateLimitFilter> registration =
                new org.springframework.boot.web.servlet.FilterRegistrationBean<>(filter);
        registration.setEnabled(false);
        return registration;
    }
    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http,
                                           ObjectProvider<ClientRegistrationRepository> clientRegistrations) throws Exception {
        if (DEFAULT_REMEMBER_ME_KEY.equals(rememberMeKey)) {
            log.warn("app.remember-me.key is not set; using an insecure built-in default. " +
                    "Set app.remember-me.key (or REMEMBER_ME_KEY env var) to a random secret before deploying.");
        }

        // Spring Security 6's default CsrfTokenRequestHandler (XorCsrfTokenRequestAttributeHandler)
        // BREACH-protects the token by XOR-masking the value it hands to Thymeleaf forms - a
        // raw cookie value read by JS and sent back verbatim as a header will NOT match what
        // that handler expects, and every fetch() POST/PUT/PATCH/DELETE gets rejected with 403
        // even with a "correct" token (confirmed by hand while verifying this fix end to end).
        // The plain CsrfTokenRequestAttributeHandler skips that masking, which is the
        // documented approach when a cookie-delivered token also needs to work as a raw header
        // value for JS-driven requests.
        CsrfTokenRequestAttributeHandler csrfRequestHandler = new CsrfTokenRequestAttributeHandler();

        CookieCsrfTokenRepository csrfTokenRepository = CookieCsrfTokenRepository.withHttpOnlyFalse();
        csrfTokenRepository.setCookieCustomizer(builder -> builder
                .sameSite(sessionCookieSameSite)
                .secure(sessionCookieSecure)
                .path("/"));

        http
            // CSRF is enabled with a JS-readable cookie (XSRF-TOKEN) so the frontend can read
            // it and send it back as the X-XSRF-TOKEN header on state-changing fetch() calls.
            // /ws/** is exempted: STOMP/SockJS fallback transports make frequent XHR requests
            // of their own and are not classic browser form/navigation targets; the WebSocket
            // handshake's allowed-origin check (see WebSocketConfig) is the relevant defense there.
            .csrf(csrf -> csrf
                .csrfTokenRepository(csrfTokenRepository)
                .csrfTokenRequestHandler(csrfRequestHandler)
                .ignoringRequestMatchers("/ws/**")
            )

            // Authorization rules - ORDER MATTERS!
            .authorizeHttpRequests(authz -> authz
                // CORS preflight
                .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                // STATIC RESOURCES FIRST (Most Important!)
                .requestMatchers("/static/**").permitAll()
                .requestMatchers("/css/**").permitAll()
                .requestMatchers("/js/**").permitAll()
                .requestMatchers("/images/**").permitAll()
                .requestMatchers("/fonts/**").permitAll()
                .requestMatchers("/*.js").permitAll()
                .requestMatchers("/*.css").permitAll()
                .requestMatchers("/favicon.ico").permitAll()
                .requestMatchers("/manifest.json").permitAll()
                .requestMatchers("/error").permitAll()

                // PUBLIC ENDPOINTS
                .requestMatchers("/auth", "/login", "/register").permitAll()
                .requestMatchers("/ws/**").permitAll()
                .requestMatchers("/oauth2/**", "/login/oauth2/**").permitAll() // OAuth2 endpoints (safe even if disabled)
                // Auth endpoints used by the standalone SPA (me/config/csrf/register/logout)
                .requestMatchers("/api/auth/**").permitAll()

                // Every other /api/** route requires authentication; each controller additionally
                // checks board membership/role before touching board data. There is
                // intentionally no permitAll() carve-out under /api/** - a prior version of
                // this file exempted /api/drawings/** and /api/boards/**, which let anyone on
                // the internet read or overwrite any board's canvas with no login at all.

                // PROTECTED ENDPOINTS
                .requestMatchers("/home", "/board/**", "/my-content", "/settings", "/templates", "/shared").authenticated()
                .requestMatchers("/api/**").authenticated()
                .anyRequest().authenticated()
            )
            .exceptionHandling(e -> e
                .defaultAuthenticationEntryPointFor(
                    new org.springframework.security.web.authentication.HttpStatusEntryPoint(org.springframework.http.HttpStatus.UNAUTHORIZED),
                    PathPatternRequestMatcher.withDefaults().matcher("/api/**")
                )
                .defaultAuthenticationEntryPointFor(
                    new org.springframework.security.web.authentication.LoginUrlAuthenticationEntryPoint("/auth"),
                    PathPatternRequestMatcher.withDefaults().matcher("/**")
                )
            )

            // FORM LOGIN
            .formLogin(form -> form
                .loginPage("/auth")
                .loginProcessingUrl("/login")
                .defaultSuccessUrl("/home", true)
                .successHandler((request, response, authentication) -> {
                    if (wantsJson(request)) {
                        Map<String, Object> body = new LinkedHashMap<>();
                        body.put("success", true);
                        body.put("redirect", frontendTarget("/home"));
                        body.put("username", authentication.getName());
                        writeJson(response, HttpStatus.OK, body);
                    } else {
                        response.sendRedirect("/home");
                    }
                })
                .failureHandler((request, response, exception) -> {
                    boolean dbUnavailable = exception instanceof AuthenticationServiceException ||
                            (exception.getCause() != null && exception.getCause() instanceof AuthenticationServiceException);
                    String message = dbUnavailable
                            ? "Aiven/MySQL is currently unavailable."
                            : "Invalid username or password. Please try again.";
                    if (wantsJson(request)) {
                        Map<String, Object> body = new LinkedHashMap<>();
                        body.put("success", false);
                        body.put("message", message);
                        writeJson(response, HttpStatus.UNAUTHORIZED, body);
                    } else {
                        String target = dbUnavailable ? "/auth?error=dbUnavailable" : "/auth?error=Invalid%20credentials";
                        response.sendRedirect(target);
                .successHandler((request, response, authentication) -> {
                    rateLimitFilter.clearUserLoginFailures(authentication.getName());
                    response.sendRedirect("/home");
                })
                .failureHandler((request, response, exception) -> {
                    boolean isDbError = exception instanceof AuthenticationServiceException ||(exception.getCause() != null && exception.getCause() instanceof AuthenticationServiceException);
                    if (!isDbError) {
                        rateLimitFilter.recordFailedLogin(request);
                    }
                    String target = isDbError? "/auth?error=dbUnavailable": "/auth?error=Invalid%20credentials";
                    try {
                        response.sendRedirect(target);
                    } 
                    catch (IOException ex) {
                        throw new RuntimeException(ex);
                    }
                })
                .usernameParameter("username")
                .passwordParameter("password")
                .permitAll()
            )

            // LOGOUT
            .logout(logout -> logout
                .logoutUrl("/logout")
                .logoutSuccessHandler((request, response, authentication) -> {
                    if (wantsJson(request)) {
                        writeJson(response, HttpStatus.OK, Map.of("success", true, "redirect", frontendTarget("/auth")));
                    } else {
                        response.sendRedirect(frontendTarget("/auth"));
                    }
                })
                .invalidateHttpSession(true)
                .clearAuthentication(true)
                .deleteCookies("JSESSIONID", "XSRF-TOKEN", "collabodraw-remember-me")
                .permitAll()
            )

            // REMEMBER ME
            .rememberMe(remember -> remember
                .key(rememberMeKey)
                .tokenValiditySeconds(604800) // 7 days
                .rememberMeParameter("remember-me")
                .rememberMeCookieName("collabodraw-remember-me")
            )

            // CORS
            // CORS
            .cors(cors -> cors.configurationSource(corsConfigurationSource()))
            .addFilterBefore(rateLimitFilter, UsernamePasswordAuthenticationFilter.class)
            .addFilterBefore(preventLoginSwitchFilter, UsernamePasswordAuthenticationFilter.class);
        // Configure Google OAuth login only when enabled.
        if (googleOAuthEnabled) {
            http.oauth2Login(oauth -> oauth
                .loginPage("/auth")
                .successHandler((request, response, authentication) ->
                        response.sendRedirect(frontendTarget("/home")))
                .failureHandler((request, response, exception) ->
                        response.sendRedirect(frontendTarget("/auth?error=OAuth2%20login%20failed")))
            );
        }

        return http.build();
    }

    /**
     * CORS configuration. Allowed origins come from a single property (app.cors.allowed-origins,
     * comma-separated, populated from CORS_ALLOWED_ORIGINS / ALLOWED_ORIGINS) instead of being
     * duplicated across SecurityConfig and WebConfig with different, conflicting values.
     * Patterns are used so wildcards such as https://*.vercel.app (preview deployments) work.
     */
    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        List<String> allowedOriginPatterns = Arrays.stream(allowedOriginsProperty.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .collect(Collectors.toList());

        CorsConfiguration configuration = new CorsConfiguration();
        configuration.setAllowedOriginPatterns(allowedOriginPatterns);
        configuration.setAllowedMethods(Arrays.asList("GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"));
        configuration.setAllowedHeaders(Arrays.asList("*"));
        configuration.setAllowCredentials(true);
        configuration.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }
}
