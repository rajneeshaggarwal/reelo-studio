package com.reelo.repo;

import com.reelo.model.MediaAsset;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface MediaAssetRepository extends JpaRepository<MediaAsset, String> {
    List<MediaAsset> findAllByProjectIdOrderByCreatedAtAsc(String projectId);
}
