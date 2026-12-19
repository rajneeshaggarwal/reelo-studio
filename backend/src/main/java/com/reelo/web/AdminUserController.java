package com.reelo.web;

import com.reelo.service.UserService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** ADMIN-only workspace user administration (enforced in SecurityConfig). */
@RestController
@RequestMapping("/api/admin/users")
public class AdminUserController {

    private final UserService users;

    public AdminUserController(UserService users) {
        this.users = users;
    }

    public record CreateUserRequest(String name, String email, String password, String role) {
    }

    public record UpdateUserRequest(String name, String role, Boolean active) {
    }

    public record ResetPasswordRequest(String password) {
    }

    @GetMapping
    public List<UserService.UserView> list() {
        return users.list();
    }

    @PostMapping
    public UserService.UserView create(@RequestBody CreateUserRequest req) {
        if (req == null) throw new IllegalArgumentException("Request body is required");
        return users.create(req.name(), req.email(), req.password(), req.role());
    }

    @PatchMapping("/{id}")
    public UserService.UserView update(@PathVariable String id, @RequestBody UpdateUserRequest req) {
        if (req == null) throw new IllegalArgumentException("Request body is required");
        return users.update(id, req.name(), req.role(), req.active());
    }

    @PostMapping("/{id}/reset-password")
    public ResponseEntity<Void> resetPassword(@PathVariable String id, @RequestBody ResetPasswordRequest req) {
        if (req == null) throw new IllegalArgumentException("Request body is required");
        users.resetPassword(id, req.password());
        return ResponseEntity.noContent().build();
    }
}
