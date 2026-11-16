package com.fictionmart.order;

import org.springframework.cache.annotation.Cacheable;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.stereotype.Component;

@Component
public class RedisOrderCache {
  private final RedisTemplate<String, String> redisTemplate;

  public RedisOrderCache(RedisTemplate<String, String> redisTemplate) {
    this.redisTemplate = redisTemplate;
  }

  @Cacheable(value = "order:summary")
  public String load(String orderId) {
    return redisTemplate.opsForValue().get("order:cache");
  }
}