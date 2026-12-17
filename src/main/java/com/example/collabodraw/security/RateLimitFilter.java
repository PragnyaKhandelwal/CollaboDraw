package com.example.collabodraw.security;

import com.example.collabodraw.service.DatabaseHealthService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.View;
import org.springframework.web.servlet.ViewResolver;

import java.io.IOException;
import java.time.Duration;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

@Component
public class RateLimitFilter extends OncePerRequestFilter {

    public static final String ATTR_RATE_LIMIT_ERROR = "rateLimitError";
    public static final String ATTR_RATE_LIMIT_TAB = "rateLimitTab";

    private final InMemoryRateLimiter rateLimiter;
    private final RateLimitProperties properties;
    private final ViewResolver viewResolver;
    private final DatabaseHealthService databaseHealthService;

    @Value("${app.oauth.google.enabled:true}")
    private boolean googleOAuthEnabled;

    public RateLimitFilter(InMemoryRateLimiter rateLimiter,
                           RateLimitProperties properties,
                           ViewResolver viewResolver,
                           DatabaseHealthService databaseHealthService) {
        this.rateLimiter = rateLimiter;
        this.properties = properties;
        this.viewResolver = viewResolver;
        this.databaseHealthService = databaseHealthService;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        if (!properties.isEnabled() || !"POST".equalsIgnoreCase(request.getMethod())) {
            filterChain.doFilter(request, response);
            return;
        }

        String path = resolvePath(request);
        if ("/login".equals(path)) {
            long retryAfter = checkLoginLimit(request);
            if (retryAfter > 0) {
                rejectWithTooManyRequests(request, response, retryAfter, "login",
                        "Too many failed login attempts. Please try again in " + retryAfter + " seconds.");
                return;
            }
        } else if ("/register".equals(path)) {
            long retryAfter = checkRegisterLimit(request);
            if (retryAfter > 0) {
                rejectWithTooManyRequests(request, response, retryAfter, "signup",
                        "Too many registration attempts. Please try again in " + retryAfter + " seconds.");
                return;
            }
        }

        filterChain.doFilter(request, response);
    }

    private String resolvePath(HttpServletRequest request) {
        String uri = request.getRequestURI();
        String contextPath = request.getContextPath();
        if (contextPath != null && !contextPath.isEmpty() && uri.startsWith(contextPath)) {
            return uri.substring(contextPath.length());
        }
        return uri;
    }

    private long checkLoginLimit(HttpServletRequest request) {
        RateLimitProperties.EndpointLimit cfg = properties.getLogin();
        Duration window = Duration.ofSeconds(cfg.getWindowSeconds());
        String ip = resolveClientIp(request);

        long ipRetry = rateLimiter.checkRetryAfterSeconds(loginIpKey(ip), cfg.getMaxAttempts(), window);
        long userRetry = 0;

        String username = request.getParameter("username");
        if (username != null && !username.isBlank()) {
            userRetry = rateLimiter.checkRetryAfterSeconds(loginUserKey(username), cfg.getMaxAttempts(), window);
        }
        return Math.max(ipRetry, userRetry);
    }

    private long checkRegisterLimit(HttpServletRequest request) {
        RateLimitProperties.EndpointLimit cfg = properties.getRegister();
        Duration window = Duration.ofSeconds(cfg.getWindowSeconds());
        String ip = resolveClientIp(request);
        return rateLimiter.tryConsume(registerIpKey(ip), cfg.getMaxAttempts(), window);
    }

    public void recordFailedLogin(HttpServletRequest request) {
        if (!properties.isEnabled()) {
            return;
        }
        Duration window = Duration.ofSeconds(properties.getLogin().getWindowSeconds());
        String ip = resolveClientIp(request);
        rateLimiter.recordAttempt(loginIpKey(ip), window);

        String username = request.getParameter("username");
        if (username != null && !username.isBlank()) {
            rateLimiter.recordAttempt(loginUserKey(username), window);
        }
    }

    public void clearUserLoginFailures(String username) {
        if (username != null && !username.isBlank()) {
            rateLimiter.reset(loginUserKey(username));
        }
    }

    public String resolveClientIp(HttpServletRequest request) {
        if (properties.isTrustForwardedFor()) {
            String forwarded = request.getHeader("X-Forwarded-For");
            if (forwarded != null && !forwarded.isBlank()) {
                String firstIp = forwarded.split(",")[0].trim();
                if (!firstIp.isEmpty()) {
                    return firstIp;
                }
            }
        }
        String remoteAddr = request.getRemoteAddr();
        return (remoteAddr != null && !remoteAddr.isBlank()) ? remoteAddr : "unknown";
    }

    private void rejectWithTooManyRequests(HttpServletRequest request,
                                           HttpServletResponse response,
                                           long retryAfterSeconds,
                                           String tab,
                                           String friendlyMessage) throws ServletException, IOException {
        response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
        response.setHeader("Retry-After", String.valueOf(retryAfterSeconds));

        try {
            boolean databaseAvailable = databaseHealthService.refresh();
            Map<String, Object> model = new HashMap<>();
            model.put("databaseAvailable", databaseAvailable);
            model.put("googleOAuthEnabled", googleOAuthEnabled);
            model.put("databaseMessage", databaseHealthService.getLastStatusMessage());
            model.put("databaseReason", databaseHealthService.getLastFailureReason());
            model.put("activeTab", tab);
            model.put("error", friendlyMessage);

            CsrfToken csrfToken = (CsrfToken) request.getAttribute(CsrfToken.class.getName());
            if (csrfToken != null) {
                model.put("_csrf", csrfToken);
            }

            View view = viewResolver.resolveViewName("auth", Locale.ENGLISH);
            if (view != null) {
                view.render(model, request, response);
                return;
            }
        } catch (Exception ex) {
            throw new ServletException("Failed to render auth view for rate-limited response", ex);
        }

        response.setContentType("text/plain;charset=UTF-8");
        response.getWriter().write(friendlyMessage);
    }

    static String loginIpKey(String ip) {
        return "login:ip:" + ip;
    }

    static String loginUserKey(String username) {
        return "login:user:" + username.trim().toLowerCase(Locale.ROOT);
    }

    static String registerIpKey(String ip) {
        return "reg:ip:" + ip;
    }
}