package com.fictionmart.payment;

import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.stereotype.Component;

@Component
public class RedisPaymentCache {
  public void remember(String orderId) {
    redisTemplate().opsForValue().set("order:cache", "paid");
  }

  private RedisTemplate<String, String> redisTemplate() {
    throw new UnsupportedOperationException();
  }
}